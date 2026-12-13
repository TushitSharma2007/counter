import { Tabs, TabsContent, TabsList, TabsTrigger } from '@repo/ui';
import { Activity } from './Activity.tsx';
import { Customers } from './Customers.tsx';
import { Desk } from './Desk.tsx';
import { LoyaltySettings, type ConsoleOutlet } from './LoyaltySettings.tsx';
import { RewardsLog } from './RewardsLog.tsx';

/**
 * The whole console in tabs. Counter leaves out the counter tab (its billing screen has its own
 * Stamps sheet, which puts a reward on the bill); the Imprint site starts on it.
 */
export function LoyaltyConsole({
  orgId,
  outlets,
  isOwner,
  withDesk,
}: {
  orgId: string;
  outlets: ConsoleOutlet[];
  isOwner: boolean;
  withDesk: boolean;
}) {
  return (
    <Tabs defaultValue={withDesk ? 'desk' : 'card'}>
      <TabsList aria-label="Loyalty">
        {withDesk ? <TabsTrigger value="desk">Counter</TabsTrigger> : null}
        <TabsTrigger value="card">Card</TabsTrigger>
        <TabsTrigger value="rewards">Rewards</TabsTrigger>
        <TabsTrigger value="customers">Customers</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
      </TabsList>
      {withDesk ? (
        <TabsContent value="desk" className="pt-6">
          <Desk orgId={orgId} outlets={outlets} />
        </TabsContent>
      ) : null}
      <TabsContent value="card" className="flex flex-col gap-10 pt-6">
        <LoyaltySettings orgId={orgId} outlets={outlets} isOwner={isOwner} withRewards={false} />
      </TabsContent>
      <TabsContent value="rewards" className="pt-6">
        <RewardsLog orgId={orgId} />
      </TabsContent>
      <TabsContent value="customers" className="pt-6">
        <Customers orgId={orgId} outlets={outlets} />
      </TabsContent>
      <TabsContent value="activity" className="pt-6">
        <Activity orgId={orgId} />
      </TabsContent>
    </Tabs>
  );
}
