// `channel.push_stopped`: a phone stopped receiving pushes, because Bark no
// longer knows it (W10 M3). Pure: open while the channel is `gone`; resolved
// by a test push that gets through; deleted with the channel.
import type { AlertDraft, SourceReport } from '#alerts/models';

export type ChannelFacts = {
  id: string;
  userId: string;
  label: string;
  state: 'pending' | 'active' | 'gone';
};

export function channelAttention(
  channels: readonly ChannelFacts[],
): SourceReport<'channel.push_stopped'> {
  const raised: AlertDraft<'channel.push_stopped'>[] = channels
    .filter(channel => channel.state === 'gone')
    .map(channel => ({
      type: 'channel.push_stopped',
      dedupeKey: `channel:${channel.id}`,
      severity: 'warning',
      variant: 'gone',
      payload: {
        channelId: channel.id,
        userId: channel.userId,
        label: channel.label,
      },
    }));
  return {
    type: 'channel.push_stopped',
    subjects: channels.map(channel => `channel:${channel.id}`),
    raised,
    unknown: [],
  };
}
