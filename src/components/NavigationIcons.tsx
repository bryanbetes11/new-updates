import type { ComponentType, CSSProperties } from 'react';
import * as Icons from './ServeIcons';

export type NavProps = { active?: boolean; className?: string; style?: CSSProperties };
export type NavigationIcon = ComponentType<NavProps>;

function navigationIcon(Icon: typeof Icons.Home): NavigationIcon {
  return function NavigationSymbol({ active, ...props }: NavProps) {
    return <Icon aria-hidden="true" data-active={active} {...props} />;
  };
}

export const HomeNavIcon = navigationIcon(Icons.Home);
export const EventsNavIcon = navigationIcon(Icons.CalendarDays);
export const AnnouncementsNavIcon = navigationIcon(Icons.Newspaper);
// Cover the transparent dots briefly, leaving the glass visible through them at rest.
export function MessagesNavIcon({ active, ...props }: NavProps) {
  return (
    <Icons.MessageCircle aria-hidden="true" data-active={active} {...props}>
      {[7, 12, 17].map(x => <circle key={x} cx={x} cy="11.3" r="1.65" opacity="0" />)}
    </Icons.MessageCircle>
  );
}
export const LibraryNavIcon = navigationIcon(Icons.Layers3);
export const SongsNavIcon = navigationIcon(Icons.Music);
export const SetsNavIcon = navigationIcon(Icons.ListMusic);
export const VideosNavIcon = navigationIcon(Icons.Video);
export const LeaveNavIcon = navigationIcon(Icons.CalendarCheck);
export const SwapsNavIcon = navigationIcon(Icons.ArrowLeftRight);
export const TeamNavIcon = navigationIcon(Icons.Users);
export const SettingsNavIcon = navigationIcon(Icons.Settings);
export const PrivacyNavIcon = navigationIcon(Icons.ShieldCheck);
export const SoundNavIcon = navigationIcon(Icons.Volume2);
export const MemberViewNavIcon = navigationIcon(Icons.Eye);
