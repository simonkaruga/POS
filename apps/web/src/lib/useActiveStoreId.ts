import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useAuthStore } from '../stores/auth';

/**
 * The store this screen works for: the signed-in user's own store, or for an owner (whose login carries no store) the
 * business's first store. Pages that sent `user.storeId` straight through sent an empty store for every owner.
 */
export function useActiveStoreId(): string {
  const user = useAuthStore((s) => s.user);
  const businessId = user?.businessId ?? '';
  const own = user?.storeId ?? '';
  const { data: first } = useQuery<{ id: string } | undefined>({
    queryKey: ['first-store', businessId],
    queryFn: () => api.get<{ id: string }[]>(`/business/${businessId}/stores`).then((s) => s[0]),
    enabled: !!businessId && !own,
    staleTime: Infinity,
  });
  return own || first?.id || '';
}
