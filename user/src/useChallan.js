import { useParams } from 'react-router-dom';
import { useApi, useSession } from '@sentra/shared';

/** The challan of the address /challans/:id, for the three pages about it. */
export function useChallan() {
  const { id } = useParams();
  const { user_id: me } = useSession();
  return { id, me, challan: useApi(`userviolations/details/${me}/${encodeURIComponent(id)}/`) };
}
