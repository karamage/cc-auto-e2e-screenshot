import { shortcut } from "../desktop.ts";
import { t } from "../i18n.ts";
import { Mark } from "./Glyph.tsx";
import { Icon } from "./Icon.tsx";

/** 画面の上端。デスクトップアプリでは、ここをつかんでウィンドウを動かす */
export function Titlebar({
  sidebarOpen,
  onToggleSidebar,
  onSearch,
  jobsSelected,
}: {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSearch: () => void;
  jobsSelected: boolean;
}) {
  const text = t();
  const toggle = `${text.shell.toggleSidebar} (${shortcut("B")})`;
  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-side" data-tauri-drag-region>
        <button
          type="button"
          className="icon-button"
          aria-label={text.shell.toggleSidebar}
          aria-pressed={sidebarOpen}
          title={toggle}
          onClick={onToggleSidebar}
        >
          <Icon name="sidebar" />
        </button>
        <a className="brand" href="#/" aria-label="CC Auto E2E Screenshot">
          <Mark />
        </a>
      </div>
      <button type="button" className="command" onClick={onSearch}>
        <Icon name="search" size={14} />
        <span>{text.palette.open}</span>
        <kbd>{shortcut("K")}</kbd>
      </button>
      <div className="titlebar-side" data-align="end" data-tauri-drag-region>
        <a className="nav" href="#/jobs" aria-current={jobsSelected ? "page" : undefined}>
          <Icon name="jobs" />
          {text.jobs.nav}
        </a>
      </div>
    </header>
  );
}
