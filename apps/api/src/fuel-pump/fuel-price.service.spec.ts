import { FuelPriceService, nextEpraEffectiveAt } from './fuel-price.service';

describe('nextEpraEffectiveAt', () => {
  it('is 00:00 Kenya time on the 15th: this month while still ahead, else next month', () => {
    // 20 Nov 2026 → 15 Dec 2026 00:00 EAT = 14 Dec 21:00 UTC
    expect(nextEpraEffectiveAt(new Date('2026-11-20T10:00:00Z')).toISOString()).toBe('2026-12-14T21:00:00.000Z');
    // 10 Nov → 15 Nov
    expect(nextEpraEffectiveAt(new Date('2026-11-10T10:00:00Z')).toISOString()).toBe('2026-11-14T21:00:00.000Z');
    // 14 Nov 22:00 EAT (19:00 UTC) is still before midnight → 15 Nov
    expect(nextEpraEffectiveAt(new Date('2026-11-14T19:00:00Z')).toISOString()).toBe('2026-11-14T21:00:00.000Z');
    // December rolls into January
    expect(nextEpraEffectiveAt(new Date('2026-12-20T10:00:00Z')).toISOString()).toBe('2027-01-14T21:00:00.000Z');
  });
});

function world() {
  const grades: any[] = [{ id: 'g1', businessId: 'b1', storeId: 's1', name: 'Diesel', pricePerLitreCents: 17100, itemId: 'i1' }];
  const items: any[] = [{ id: 'i1', businessId: 'b1', retailPriceCents: 17100 }];
  const changes: any[] = [];
  const match = (row: any, where: any) => Object.entries(where ?? {}).every(([k, v]: [string, any]) => {
    if (v && typeof v === 'object' && 'lte' in v) return row[k] <= v.lte;
    if (v && typeof v === 'object' && 'in' in v) return v.in.includes(row[k]);
    if (v instanceof Date) return row[k] instanceof Date && row[k].getTime() === v.getTime();
    return row[k] === v || v === undefined;
  });
  const prisma: any = {
    fuelGrade: {
      findMany: async ({ where }: any) => grades.filter((g) => match(g, where)),
      findFirst: async ({ where }: any) => grades.find((g) => match(g, where)) ?? null,
      updateMany: async ({ where, data }: any) => { const hit = grades.filter((g) => match(g, where)); hit.forEach((g) => Object.assign(g, data)); return { count: hit.length }; },
    },
    item: { updateMany: async ({ where, data }: any) => { const hit = items.filter((i) => match(i, where)); hit.forEach((i) => Object.assign(i, data)); return { count: hit.length }; } },
    fuelPriceChange: {
      create: async ({ data }: any) => { const r = { id: `c${changes.length + 1}`, status: 'SCHEDULED', ...data }; changes.push(r); return r; },
      findMany: async ({ where }: any) => changes.filter((c) => match(c, where)).sort((a, b) => a.effectiveAt - b.effectiveAt),
      updateMany: async ({ where, data }: any) => { const hit = changes.filter((c) => match(c, where)); hit.forEach((c) => Object.assign(c, data)); return { count: hit.length }; },
    },
  };
  prisma.$transaction = async (fn: any) => fn(prisma);
  return { svc: new FuelPriceService(prisma), grades, items, changes };
}

describe('FuelPriceService', () => {
  it('schedules a change and applies it when due, to the pump and the invoiced item', async () => {
    const w = world();
    const at = new Date(Date.now() + 3600_000).toISOString();
    await w.svc.schedule('b1', 'u1', { changes: [{ gradeId: 'g1', newPriceCents: 16550 }], effectiveAt: at });
    expect(w.grades[0].pricePerLitreCents).toBe(17100);
    expect(await w.svc.applyDue('b1', new Date(Date.now() + 2 * 3600_000))).toBe(1);
    expect(w.grades[0].pricePerLitreCents).toBe(16550);
    expect(w.items[0].retailPriceCents).toBe(16550);
    expect(w.changes[0]).toMatchObject({ status: 'APPLIED', oldPriceCents: 17100, newPriceCents: 16550 });
    // Applying again does nothing.
    expect(await w.svc.applyDue('b1', new Date(Date.now() + 3 * 3600_000))).toBe(0);
  });

  it('applies at once when the time is already past, and refuses nonsense prices', async () => {
    const w = world();
    await w.svc.schedule('b1', 'u1', { changes: [{ gradeId: 'g1', newPriceCents: 16000 }], effectiveAt: new Date(Date.now() - 1000).toISOString() });
    expect(w.grades[0].pricePerLitreCents).toBe(16000);
    await expect(w.svc.schedule('b1', 'u1', { changes: [{ gradeId: 'g1', newPriceCents: 0 }] })).rejects.toThrow();
    await expect(w.svc.schedule('b1', 'u1', { changes: [{ gradeId: 'nope', newPriceCents: 100 }] })).rejects.toThrow('Grade not found');
  });

  it('a cancelled change never happens; scheduling again for the same time replaces it', async () => {
    const w = world();
    const at = new Date(Date.now() + 3600_000).toISOString();
    const [first] = await w.svc.schedule('b1', 'u1', { changes: [{ gradeId: 'g1', newPriceCents: 16500 }], effectiveAt: at });
    await w.svc.schedule('b1', 'u1', { changes: [{ gradeId: 'g1', newPriceCents: 16600 }], effectiveAt: at });
    expect(w.changes.find((c) => c.id === first.id)?.status).toBe('CANCELLED');
    await w.svc.cancel('b1', w.changes[1].id);
    expect(await w.svc.applyDue('b1', new Date(Date.now() + 2 * 3600_000))).toBe(0);
    expect(w.grades[0].pricePerLitreCents).toBe(17100);
  });
});
