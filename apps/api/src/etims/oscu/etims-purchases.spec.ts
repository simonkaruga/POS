import { EtimsOscuService, encrypt } from './etims-oscu.service';
import { EtimsPurchasesService, parseKraStamp } from './etims-purchases.service';
import { buildPurchasePayload, readSupplierInvoice } from './oscu-payloads';

/**
 * Supplier eTIMS invoices: fetched from KRA (/selectTrnsPurchaseSalesList) into an inbox, confirmed as purchases
 * (/insertTrnsPurchase) with KRA's own figures, gapless purchase numbers, and goods received that no invoice covers.
 */

const creds = { version: 2, tin: 'P051234567A', bhfId: '00', dvcSrlNo: 'DVC1', cmcKey: 'KEY' };

/** A saleList record shaped like KRA's: amounts in shillings, sometimes as strings. */
const cementInvoice = (invcNo = 1201, rcptTyCd = 'S') => ({
  spplrTin: 'P000111222B', spplrNm: 'Bamburi Distributors Ltd', spplrBhfId: '00', spplrInvcNo: invcNo,
  rcptTyCd, pmtTyCd: '02', cfmDt: '2026-11-18 10:15:00', salesDt: '20261118', stockRlsDt: '2026-11-18 10:15:00',
  totItemCnt: 1,
  taxblAmtA: 0, taxblAmtB: '67241.38', taxblAmtC: 0, taxblAmtD: 0, taxblAmtE: 0,
  taxRtA: 0, taxRtB: 16, taxRtC: 0, taxRtD: 0, taxRtE: 8,
  taxAmtA: 0, taxAmtB: '10758.62', taxAmtC: 0, taxAmtD: 0, taxAmtE: 0,
  totTaxblAmt: '67241.38', totTaxAmt: '10758.62', totAmt: '78000.00', remark: null,
  itemList: [{
    itemSeq: 1, itemClsCd: '3011150101', itemCd: 'KE2NTBA0000012', itemNm: 'Bamburi Cement 50kg', bcd: null,
    pkgUnitCd: 'BA', pkg: 100, qtyUnitCd: 'BA', qty: 100, prc: 780, splyAmt: 78000, dcRt: 0, dcAmt: 0,
    taxTyCd: 'B', taxblAmt: 67241.38, taxAmt: 10758.62, totAmt: 78000,
  }],
});

describe('purchase payloads', () => {
  it('reads a supplier invoice from KRA, string amounts included', () => {
    expect(readSupplierInvoice(cementInvoice())).toMatchObject({
      spplrTin: 'P000111222B', spplrInvcNo: 1201, salesDt: '20261118', totAmtCents: 7800000, totTaxAmtCents: 1075862, totItemCnt: 1,
    });
    expect(readSupplierInvoice({ spplrNm: 'No PIN' })).toBeNull();
  });

  it("confirms with KRA's own figures: automatic registration, approved, supplier's lines kept", () => {
    const body = buildPurchasePayload({ invcNo: 7, supplierInvoice: cementInvoice(), confirmedAt: new Date('2026-11-20T07:00:00Z'), operator: { id: 'u1', name: 'Wanjiru' } });
    expect(body).toMatchObject({
      invcNo: 7, orgInvcNo: 0, spplrTin: 'P000111222B', spplrInvcNo: 1201, regTyCd: 'A', pchsTyCd: 'N', rcptTyCd: 'P',
      pmtTyCd: '02', pchsSttsCd: '02', pchsDt: '20261118', totItemCnt: 1,
      taxblAmtB: 67241.38, taxAmtB: 10758.62, taxRtB: 16, totTaxblAmt: 67241.38, totTaxAmt: 10758.62, totAmt: 78000,
      regrId: 'u1', regrNm: 'Wanjiru', modrId: 'u1', modrNm: 'Wanjiru',
    });
    expect((body.itemList as any[])[0]).toMatchObject({
      itemSeq: 1, itemClsCd: '3011150101', spplrItemClsCd: '3011150101', spplrItemCd: 'KE2NTBA0000012', spplrItemNm: 'Bamburi Cement 50kg',
      qty: 100, prc: 780, splyAmt: 78000, taxTyCd: 'B', taxAmt: 10758.62, totAmt: 78000,
    });
  });

  it("turns a supplier's credit note into a credit note after purchase", () => {
    const body = buildPurchasePayload({ invcNo: 8, supplierInvoice: cementInvoice(1202, 'R'), confirmedAt: new Date(), operator: { id: 'u1', name: 'W' } });
    expect(body.rcptTyCd).toBe('R');
  });

  it('refuses an invoice with no lines or no sale date', () => {
    expect(() => buildPurchasePayload({ invcNo: 1, supplierInvoice: { ...cementInvoice(), itemList: [] }, confirmedAt: new Date(), operator: { id: 'u', name: 'u' } })).toThrow('no lines');
    expect(() => buildPurchasePayload({ invcNo: 1, supplierInvoice: { ...cementInvoice(), salesDt: '' }, confirmedAt: new Date(), operator: { id: 'u', name: 'u' } })).toThrow('no sale date');
  });

  it("reads KRA's two timestamp forms as Kenya time", () => {
    expect(parseKraStamp('20261118101500')?.toISOString()).toBe('2026-11-18T07:15:00.000Z');
    expect(parseKraStamp('2026-11-18 10:15:00')?.toISOString()).toBe('2026-11-18T07:15:00.000Z');
    expect(parseKraStamp(null)).toBeNull();
  });
});

function world() {
  process.env.ENCRYPTION_KEY = 'a'.repeat(64);
  const business: any = { id: 'b1', etimsMode: 'PRODUCTION', etimsCredentialsEncrypted: encrypt(creds), etimsPchsSeq: 0, etimsPurchaseLastReqDt: null };
  const rows: any[] = [];
  const suppliers = [{ id: 'sup1', businessId: 'b1', kraPin: 'P000111222B' }];
  const orders: any[] = [
    { id: 'po1', businessId: 'b1', poNumber: 'PO-1', invoiceNumber: 'INV-9', status: 'RECEIVED', createdAt: new Date(), supplier: { id: 'sup1', name: 'Bamburi Distributors Ltd', kraPin: 'P000111222B', phone: null }, items: [{ id: 'poi1', agreedPriceCents: 78000 }], grns: [{ receivedAt: new Date(), items: [{ poItemId: 'poi1', quantityReceived: 100 }] }] },
    { id: 'po2', businessId: 'b1', poNumber: 'PO-2', invoiceNumber: null, status: 'RECEIVED', createdAt: new Date(), supplier: { id: 'sup2', name: 'Mabati Rolling', kraPin: null, phone: '0700' }, items: [{ id: 'poi2', agreedPriceCents: 50000 }], grns: [{ receivedAt: new Date(), items: [{ poItemId: 'poi2', quantityReceived: 10 }] }] },
  ];
  const pick = (o: any, data: any) => {
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && 'increment' in (v as any)) o[k] = (o[k] ?? 0) + (v as any).increment;
      else o[k] = v;
    }
    return o;
  };
  let nextId = 1;
  const prisma: any = {
    business: {
      findUnique: async () => business,
      findMany: async () => [business],
      update: async ({ data }: any) => pick(business, data),
      updateMany: async ({ where, data }: any) => {
        const ok = Object.entries(where).every(([k, v]) => k === 'id' || business[k] === v);
        if (ok) pick(business, data);
        return { count: ok ? 1 : 0 };
      },
    },
    supplier: { findMany: async ({ where }: any) => suppliers.filter((s) => where.kraPin.in.includes(s.kraPin)) },
    etimsPurchase: {
      findUnique: async ({ where }: any) => {
        const k = where.businessId_spplrTin_spplrBhfId_spplrInvcNo_rcptTyCd;
        return rows.find((r) => r.businessId === k.businessId && r.spplrTin === k.spplrTin && r.spplrBhfId === k.spplrBhfId && r.spplrInvcNo === k.spplrInvcNo && r.rcptTyCd === k.rcptTyCd) ?? null;
      },
      findFirst: async ({ where }: any) => rows.find((r) => r.id === where.id && r.businessId === where.businessId) ?? null,
      findMany: async ({ where }: any) => rows.filter((r) => r.businessId === where.businessId && (!where.purchaseOrderId || r.purchaseOrderId) && (!where.status?.not || r.status !== where.status.not)),
      create: async ({ data }: any) => { const r = { id: `p${nextId++}`, status: 'PENDING', purchaseOrderId: null, note: null, ...data }; rows.push(r); return r; },
      update: async ({ where, data }: any) => pick(rows.find((r) => r.id === where.id), data),
      groupBy: async () => {
        const by = new Map<string, any>();
        for (const r of rows) {
          const g = by.get(r.status) ?? { status: r.status, _count: { _all: 0 }, _sum: { totAmtCents: 0, totTaxAmtCents: 0 } };
          g._count._all++; g._sum.totAmtCents += r.totAmtCents; g._sum.totTaxAmtCents += r.totTaxAmtCents;
          by.set(r.status, g);
        }
        return [...by.values()];
      },
    },
    purchaseOrder: {
      findFirst: async ({ where }: any) => orders.find((o) => o.id === where.id && o.businessId === where.businessId) ?? null,
      findMany: async () => orders,
    },
    etimsCallLog: { create: async ({ data }: any) => data },
  };
  const kra = { calls: [] as Array<{ path: string; body: any }>, answers: [] as any[] };
  (global as any).fetch = jest.fn(async (url: string, init: any) => {
    const path = new URL(url).pathname.replace('/etims-api', '');
    const body = JSON.parse(init.body);
    kra.calls.push({ path, body });
    const next = kra.answers.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next ?? { resultCd: '000', resultDt: '20261120093000', data: {} }), { status: 200 });
  });
  const svc = new EtimsPurchasesService(prisma, new EtimsOscuService(prisma));
  return { svc, business, rows, kra };
}

describe('EtimsPurchasesService', () => {
  it('fetches new supplier invoices, links the supplier by KRA PIN, and asks only for newer ones next time', async () => {
    const w = world();
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120093000', data: { saleList: [cementInvoice(1201), cementInvoice(1202)] } });
    expect(await w.svc.sync('b1')).toEqual({ fetched: 2, added: 2 });
    expect(w.kra.calls[0]).toMatchObject({ path: '/selectTrnsPurchaseSalesList', body: { lastReqDt: '20000101000000', tin: 'P051234567A', cmcKey: 'KEY' } });
    expect(w.rows.map((r) => [r.spplrInvcNo, r.supplierId, r.totAmtCents])).toEqual([[1201, 'sup1', 7800000], [1202, 'sup1', 7800000]]);

    // Next fetch: from KRA's clock, and "001 no search result" is just an empty inbox.
    w.kra.answers.push({ resultCd: '001', resultMsg: 'There is no search result', resultDt: '20261121060000' });
    expect(await w.svc.sync('b1')).toEqual({ fetched: 0, added: 0 });
    expect(w.kra.calls[1].body.lastReqDt).toBe('20261120093000');
    expect(w.business.etimsPurchaseLastReqDt).toBe('20261121060000');
  });

  it('does not add the same invoice twice', async () => {
    const w = world();
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120093000', data: { saleList: [cementInvoice(1201)] } });
    await w.svc.sync('b1');
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120100000', data: { saleList: [cementInvoice(1201)] } });
    expect((await w.svc.sync('b1')).added).toBe(0);
    expect(w.rows).toHaveLength(1);
  });

  it('confirms with gapless purchase numbers and links the purchase order', async () => {
    const w = world();
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120093000', data: { saleList: [cementInvoice(1201), cementInvoice(1202)] } });
    await w.svc.sync('b1');
    const [a, b] = w.rows;
    await w.svc.confirm('b1', a.id, { id: 'u1', name: 'Wanjiru' }, { purchaseOrderId: 'po1' });
    await w.svc.confirm('b1', b.id, { id: 'u1', name: 'Wanjiru' });
    const sent = w.kra.calls.filter((c) => c.path === '/insertTrnsPurchase');
    expect(sent.map((c) => c.body.invcNo)).toEqual([1, 2]);
    expect(sent[0].body).toMatchObject({ spplrInvcNo: 1201, totAmt: 78000, regTyCd: 'A', pchsSttsCd: '02' });
    expect(a).toMatchObject({ status: 'CONFIRMED', invcNo: 1, purchaseOrderId: 'po1' });
  });

  it('hands the number back when KRA refuses, and keeps the invoice open with the reason', async () => {
    const w = world();
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120093000', data: { saleList: [cementInvoice(1201)] } });
    await w.svc.sync('b1');
    w.kra.answers.push({ resultCd: '910', resultMsg: 'Request parameter error' });
    await expect(w.svc.confirm('b1', w.rows[0].id, { id: 'u1', name: 'W' })).rejects.toThrow('910');
    expect(w.business.etimsPchsSeq).toBe(0);
    expect(w.rows[0]).toMatchObject({ status: 'FAILED' });
    // KRA unreachable: also nothing recorded, number back, still open.
    w.kra.answers.push(new Error('ECONNRESET'));
    await expect(w.svc.confirm('b1', w.rows[0].id, { id: 'u1', name: 'W' })).rejects.toThrow('could not be reached');
    expect(w.business.etimsPchsSeq).toBe(0);
  });

  it('records "not ours" with a reason and never sends it to KRA', async () => {
    const w = world();
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120093000', data: { saleList: [cementInvoice(1201)] } });
    await w.svc.sync('b1');
    await expect(w.svc.reject('b1', w.rows[0].id, { id: 'u1', name: 'W' }, '')).rejects.toThrow('Say why');
    await w.svc.reject('b1', w.rows[0].id, { id: 'u1', name: 'W' }, 'Never delivered');
    expect(w.rows[0]).toMatchObject({ status: 'REJECTED', note: 'Never delivered' });
    await expect(w.svc.confirm('b1', w.rows[0].id, { id: 'u1', name: 'W' })).rejects.toThrow('Reopen');
    expect(w.kra.calls.filter((c) => c.path === '/insertTrnsPurchase')).toHaveLength(0);
  });

  it('lists goods received that no eTIMS invoice covers yet', async () => {
    const w = world();
    w.kra.answers.push({ resultCd: '000', resultDt: '20261120093000', data: { saleList: [cementInvoice(1201)] } });
    await w.svc.sync('b1');
    await w.svc.link('b1', w.rows[0].id, 'po1');
    const s = await w.svc.summary('b1', new Date().getFullYear());
    expect(s.uncovered.orders.map((o) => o.poNumber)).toEqual(['PO-2']);
    expect(s.uncovered.valueCents).toBe(500000);
    expect(s.pending).toMatchObject({ count: 1, totalCents: 7800000 });
  });

  it('refuses to work for a business that is not live on KRA', async () => {
    const w = world();
    w.business.etimsMode = 'SANDBOX';
    await expect(w.svc.sync('b1')).rejects.toThrow('Connect this business to KRA eTIMS first');
  });
});
