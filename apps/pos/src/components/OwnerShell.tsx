// The owner's back office on a PC: a grouped menu down the left of every owner page, so the
// whole business is one click away instead of a trip back to My outlets. On a phone or tablet
// the pages keep their own back link and Home lists the same menu.
import { brand } from '@repo/config/brand';
import { signOut } from '@repo/db';
import { Avatar, cx, Icon } from '@repo/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import type { ReactNode } from 'react';
import { db } from '../lib/db.ts';
import { forgetPersonal } from '../lib/personal.ts';
import type { NavItem } from './owner-nav.ts';
import { useOwnerNav } from './use-owner-nav.ts';

const itemClass =
  'flex h-9 items-center gap-3 rounded-md px-3 text-sm text-canvas/75 hover:bg-canvas/5 hover:text-canvas';
const activeClass = '!bg-canvas/10 font-medium !text-canvas';

/** One menu entry; settings that live in a sheet on Home open it through `?open=`. */
export function NavLink({
  item,
  className,
  children,
}: {
  item: NavItem;
  className: string;
  children: ReactNode;
}) {
  if (item.open) {
    return (
      <Link to="/home" search={{ open: item.open }} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <Link
      to={item.to}
      className={className}
      activeOptions={{ exact: true, includeSearch: false }}
      activeProps={{ className: activeClass, 'aria-current': 'page' }}
    >
      {children}
    </Link>
  );
}

export function OwnerShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { me, groups } = useOwnerNav();

  const leave = async () => {
    forgetPersonal();
    await signOut(db);
    await navigate({ to: '/login' });
  };

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside
        aria-label="Back office"
        className="sticky top-0 hidden h-dvh flex-col border-r border-canvas/10 bg-ink text-canvas lg:flex"
      >
        <div className="flex h-16 shrink-0 items-center px-5">
          <span className="font-display text-lg font-semibold">{brand.pos.name}</span>
          <span className="ml-2 text-xs tracking-wide text-canvas/50 uppercase">Back office</span>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4">
          {groups.map((group) => (
            <div key={group.title} className="mt-3 first:mt-0">
              <p className="px-3 pb-1 text-xs font-medium tracking-wide text-canvas/45 uppercase">
                {group.title}
              </p>
              <ul>
                {group.items.map((item) => (
                  <li key={item.label}>
                    <NavLink item={item} className={itemClass}>
                      <Icon icon={item.icon} size={18} className="shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2 border-t border-canvas/10 px-3 py-3">
          {me ? (
            <>
              <Avatar name={me.name} id={me.userId} size={32} />
              <div className="min-w-0 flex-1 leading-tight">
                <p className="truncate text-sm font-medium">{me.name}</p>
                <p className="text-xs text-canvas/55 capitalize">{me.role}</p>
              </div>
            </>
          ) : (
            <span className="flex-1" />
          )}
          <button
            type="button"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => void leave()}
            className={cx(
              'grid size-10 place-items-center rounded-md text-canvas/75 hover:bg-canvas/10',
            )}
          >
            <Icon icon={LogOut} size={18} />
          </button>
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
