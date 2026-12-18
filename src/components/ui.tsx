// Komponen tampilan bersama: kerangka panel admin, badge, navigasi halaman, judul kolom yang bisa diurutkan.
import { ADMIN_MENU, APP_VERSION, HOLDERS, ITEM_STATUS, PER_PAGE, PIN_ONLY_PAGES, ROLES, VIEWER_PAGES, type HolderType, type MenuItem } from '@/lib/config';
import { readFlash, type Session } from '@/lib/auth';
import { identity } from '@/lib/settings';
import { itemStatusLabel } from '@/lib/inventory';
import { asset, qs } from '@/lib/page';
import { num } from '@/lib/util';

function menuFor(session: Session): MenuItem[] {
  if (session.role === 'superadmin') return ADMIN_MENU;
  const allowed = (url: string) => (session.role === 'viewer' ? VIEWER_PAGES.includes(url) : !PIN_ONLY_PAGES.includes(url));
  const filter = (items: MenuItem[]): MenuItem[] => items.flatMap((item) => {
    if (item.children) {
      const children = filter(item.children);
      return children.length ? [{ ...item, children }] : [];
    }
    return allowed(item.url ?? '') ? [item] : [];
  });
  return filter(ADMIN_MENU);
}

function MenuLink({ item, active }: { item: MenuItem; active: string }) {
  const on = item.url === active;
  return (
    <a href={item.url} className={on ? 'active' : undefined} aria-current={on ? 'page' : undefined}>
      {item.icon ? <i className={item.icon} /> : null}{item.label}
    </a>
  );
}

/** Kerangka halaman admin: sidebar, topbar, isi, pesan flash. */
export async function AdminPage({ title, active, session, children }: { title: string; active: string; session: Session; children: React.ReactNode }) {
  const [id, flash] = await Promise.all([identity(), readFlash()]);
  const menu = menuFor(session);
  return (
    <>
      <title>{`${title} | ${id.appName} — ${id.school}`}</title>
      <div className="ip-admin">
        <aside className="ip-sidebar offcanvas-lg offcanvas-start" tabIndex={-1} id="ip-sidebar" aria-label="Menu admin">
          <div className="offcanvas-header d-lg-none">
            <span className="fw-semibold">Menu</span>
            <button type="button" className="btn-close" data-bs-dismiss="offcanvas" data-bs-target="#ip-sidebar" aria-label="Tutup" />
          </div>
          <div className="offcanvas-body d-block">
            <div className="ip-sidebar-brand">
              <a className="ip-brand" href={session.role === 'viewer' ? VIEWER_PAGES[0] : '/admin'}>
                <img src={asset('images/logo-white.png')} alt="Logo" />
                <span>{id.appName}</span>
              </a>
            </div>
            <ul className="ip-menu" id="ip-menu">
              {menu.map((item, i) => {
                if (!item.children) return <li key={i}><MenuLink item={item} active={active} /></li>;
                const groupId = 'ip-menu-group-' + i;
                const open = item.children.some((c) => c.url === active);
                return (
                  <li className="ip-menu-group" key={i}>
                    <button className={'ip-menu-toggle' + (open ? '' : ' collapsed')} type="button" data-bs-toggle="collapse" data-bs-target={'#' + groupId}
                      aria-expanded={open ? 'true' : 'false'} aria-controls={groupId} data-ip-active={open ? '' : undefined}>
                      <i className={item.icon} /><span>{item.label}</span><i className="ri-arrow-down-s-line ip-menu-caret" aria-hidden="true" />
                    </button>
                    <ul className={'ip-submenu collapse' + (open ? ' show' : '')} id={groupId} data-bs-parent="#ip-menu">
                      {item.children.map((c) => <li key={c.url}><MenuLink item={c} active={active} /></li>)}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
        <div className="ip-admin-main">
          <header className="ip-topbar">
            <button className="btn btn-light d-lg-none" type="button" data-bs-toggle="offcanvas" data-bs-target="#ip-sidebar" aria-controls="ip-sidebar" aria-label="Buka menu">
              <i className="ri-menu-line" />
            </button>
            <h1 className="flex-grow-1">{title}</h1>
            <span className="ip-version small text-secondary text-nowrap" title={ROLES[session.role].desc}>
              <span className={'badge me-1 ' + (session.role === 'viewer' ? 'text-bg-secondary' : session.role === 'superadmin' ? 'text-bg-primary' : 'text-bg-info')}>{ROLES[session.role].label}</span>
              <span className="d-none d-sm-inline">{session.kind === 'pin' ? 'PIN' : session.email} · </span>v{APP_VERSION}
            </span>
            <form method="post" action="/auth/logout">
              <input type="hidden" name="csrf" value={session.csrf} />
              <button className="btn btn-light" type="submit"><i className="ri-logout-box-r-line me-1" />Keluar</button>
            </form>
          </header>
          <main className="ip-content">{children}</main>
          <footer className="px-3 py-2 small text-secondary">&copy; {new Date().getFullYear()} {id.school}</footer>
        </div>
      </div>
      {flash ? <span hidden data-flash={flash[0]} data-flash-type={flash[1]} /> : null}
    </>
  );
}

export function Csrf({ session }: { session: Session }) {
  return <input type="hidden" name="csrf" value={session.csrf} />;
}

export function ItemBadge({ status, cat = 'laptop' }: { status: string; cat?: string }) {
  return <span className={'badge ' + (ITEM_STATUS[status]?.[1] ?? 'text-bg-secondary')}>{itemStatusLabel(status, cat)}</span>;
}

export function PersonBadge({ type, status }: { type: HolderType | string; status: string }) {
  if (status === 'deleted') return <span className="badge text-bg-light border">Dihapus</span>;
  const [label, cls] = HOLDERS[type as HolderType]?.status[status] ?? [status, 'text-bg-secondary'];
  return <span className={'badge ' + cls}>{label}</span>;
}

export function LevelBadge({ level }: { level: string | null | undefined }) {
  return level ? <span className="badge inv-level">{level}</span> : null;
}

/** Navigasi halaman untuk daftar server-side. query = parameter yang dipertahankan. */
export function Pager({ total, page, query }: { total: number; page: number; query: Record<string, unknown> }) {
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const from = total ? (page - 1) * PER_PAGE + 1 : 0;
  const link = (p: number, label: string, disabled = false, active = false) => (
    <li key={label + p} className={'page-item' + (disabled ? ' disabled' : '') + (active ? ' active' : '')}>
      <a className="page-link" href={qs({ ...query, page: p === 1 ? '' : p }) || '?'} aria-current={active ? 'page' : undefined}>{label}</a>
    </li>
  );
  const nums = [...new Set([1, ...Array.from({ length: 5 }, (_, i) => page - 2 + i).filter((p) => p >= 1 && p <= pages), pages])];
  return (
    <div className="ip-table-foot">
      <span>{total ? `Menampilkan ${num(from)}–${num(Math.min(page * PER_PAGE, total))} dari ${num(total)}` : ''}</span>
      {pages > 1 ? (
        <ul className="pagination pagination-sm mb-0">
          {link(Math.max(1, page - 1), '‹', page === 1)}
          {nums.map((p) => link(p, String(p), false, p === page))}
          {link(Math.min(pages, page + 1), '›', page === pages)}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Judul kolom yang bisa diurutkan di server. Klik = naik, klik lagi = turun. query = filter halaman tanpa sort/page.
 */
export function SortTh({ query, current, def, k, label, labels = ['A-Z', 'Z-A'] }: {
  query: Record<string, unknown>; current: string; def: string; k: string; label: string; labels?: [string, string];
}) {
  const cur = current || def;
  const active = cur.replace(/^-/, '') === k;
  const desc = active && cur.startsWith('-');
  const next = active && !desc ? '-' + k : k;
  const icon = active ? (desc ? 'ri-sort-desc' : 'ri-sort-asc') : 'ri-arrow-up-down-line text-secondary';
  return (
    <th aria-sort={active ? (desc ? 'descending' : 'ascending') : undefined}>
      <a className="inv-sort text-reset text-decoration-none text-nowrap" href={qs({ sort: next === def ? '' : next, ...query }) || '?'}
        title={'Urutkan ' + (next === '-' + k ? labels[1] : labels[0])}>
        {label} <i className={icon} aria-hidden="true" />
      </a>
    </th>
  );
}

/** Form hapus satu baris (dikonfirmasi lewat SweetAlert di ipeka.js). */
export function DeleteForm({ action, session, id, confirm, label = 'Hapus', extra }: {
  action: string; session: Session; id: number; confirm: string; label?: string; extra?: Record<string, string>;
}) {
  return (
    <form className="d-inline" method="post" action={action} data-confirm-delete={confirm}>
      <Csrf session={session} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value="delete" />
      {Object.entries(extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button className="btn btn-danger btn-sm" type="submit" aria-label={label}><i className="ri-delete-bin-line" /></button>
    </form>
  );
}

export function Empty({ cols, children }: { cols: number; children: React.ReactNode }) {
  return <tr><td colSpan={cols} className="text-center text-secondary py-4">{children}</td></tr>;
}

/** Atribut data-* berisi JSON (dibaca inventory.js). */
export function json(data: unknown): string {
  return JSON.stringify(data);
}
