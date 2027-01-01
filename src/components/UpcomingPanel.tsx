import Panel from '@/components/Panel';
import PaymentCalendar from '@/components/PaymentCalendar';
import PaymentTimeline from '@/components/PaymentTimeline';
import ToggleGroup from '@/components/ToggleGroup';
import type { DashboardTransaction } from '../dashboard-data.ts';
import type { FormatMoney } from '../format.ts';
import { useStoredPreference } from '../stored-preference.ts';
import type { UpcomingPayment } from '../subscriptions.ts';
import { usePhoneWidth } from '../use-phone-width.ts';

const views = ['timeline', 'calendar'] as const;

/** The payments expected in the days ahead, along a line or in a calendar. */
export default function UpcomingPanel(props: {
  payments: UpcomingPayment<DashboardTransaction>[];
  today: Date;
  days: number;
  money: FormatMoney;
}) {
  // Remembered apart, because each width starts with the view that suits it.
  const wide = useStoredPreference('atoll-upcoming-view', views, 'timeline');
  const phone = useStoredPreference('atoll-upcoming-view-phone', views, 'calendar');
  const [view, setView] = usePhoneWidth() ? phone : wide;
  const View = view === 'calendar' ? PaymentCalendar : PaymentTimeline;

  return (
    <Panel
      title={`Next ${props.days} days`}
      action={
        <ToggleGroup
          label="Show payments as"
          options={[
            { value: 'timeline', label: 'Timeline' },
            { value: 'calendar', label: 'Calendar' },
          ]}
          value={view}
          onChange={setView}
        />
      }
    >
      <View {...props} />
    </Panel>
  );
}
