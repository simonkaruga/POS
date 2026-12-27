import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { UtensilsCrossed } from 'lucide-react';
import { useBusinessModules } from '../lib/useRestaurantAccess';

/**
 * Tables, the kitchen display and the waitlist need the Restaurant module. Without it the server refuses their data, and
 * the screen used to spin forever. This says why and where to switch it on.
 */
export default function RequireRestaurant({ children }: { children: ReactNode }) {
  const { restaurant, loaded } = useBusinessModules();
  if (!loaded || restaurant) return <>{children}</>;
  return (
    <div className="flex items-center justify-center min-h-[60vh] p-6">
      <div className="max-w-md w-full bg-white border rounded-2xl p-8 text-center shadow-sm">
        <div className="w-12 h-12 rounded-full bg-orange-50 text-orange-600 flex items-center justify-center mx-auto mb-4">
          <UtensilsCrossed className="w-6 h-6" aria-hidden />
        </div>
        <h2 className="text-lg font-bold text-gray-900">The Restaurant module is off</h2>
        <p className="text-sm text-gray-600 mt-2">
          Tables, bar tabs, the kitchen display and the waitlist are part of the Restaurant module. Switch it on in Settings, under
          "Also run", if this business serves food or drinks.
        </p>
        <Link to="/settings" className="inline-block mt-5 px-5 py-2.5 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700">
          Open Settings
        </Link>
      </div>
    </div>
  );
}
