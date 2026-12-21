// Keep the original component names for older routes.
import * as Icons from './ServeIcons';
import type { NavProps } from './NavigationIcons';

function legacyIcon(Glyph: typeof Icons.Home) {
  return function Symbol({ active, ...props }: NavProps) {
    return <Glyph size={22} data-active={active} {...props} />;
  };
}

export const HomeIcon = legacyIcon(Icons.Home);
export const CalendarIcon = legacyIcon(Icons.CalendarDays);
export const NewsIcon = legacyIcon(Icons.Newspaper);
export const MediaIcon = legacyIcon(Icons.Layers3);
export const UserIcon = legacyIcon(Icons.User);
export const TeamIcon = legacyIcon(Icons.Users);
export const MoreIcon = legacyIcon(Icons.MoreHorizontal);
export const LeaveIcon = legacyIcon(Icons.CalendarOff);
export const RequestsIcon = legacyIcon(Icons.ListChecks);
export const ShieldNavIcon = legacyIcon(Icons.ShieldCheck);
export const MessageIcon = legacyIcon(Icons.MessageCircle);
export const BellIcon = legacyIcon(Icons.Bell);
