import {useId, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent} from 'react';
import {appStoreURL} from './AppStoreLink';
import {readPreference, writePreference} from './storage';
import './practice-app-download.css';

const desktopLayout = window.matchMedia('(min-width: 840px) and (min-height: 480px)');
const visibilityKey = 'piclex-web.practice-app-download';
const compactVisibilityKey = visibilityKey + '.compact';
const positionKey = visibilityKey + '.position';

type Position = {x: number; y: number};
type Drag = {
  pointer: number;
  start: Position;
  offset: Position;
  position?: Position;
};

function subscribeToLayout(update: () => void) {
  desktopLayout.addEventListener('change', update);
  return () => desktopLayout.removeEventListener('change', update);
}

function readPosition(): Position | null {
  try {
    const value = JSON.parse(readPreference(positionKey) ?? 'null') as Position | null;
    if (value && Number.isFinite(value.x) && Number.isFinite(value.y) &&
        value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1) return value;
  } catch {
    // Ignore invalid saved positions.
  }
  return null;
}

function fraction(offset: number, travel: number) {
  return travel > 0 ? Math.max(0, Math.min(1, offset / travel)) : 0;
}

export default function PracticeAppDownload() {
  const wide = useSyncExternalStore(subscribeToLayout, () => desktopLayout.matches);
  const [wideExpanded, setWideExpanded] = useState(() => readPreference(visibilityKey) !== 'collapsed');
  const [compactExpanded, setCompactExpanded] = useState(() => readPreference(compactVisibilityKey) === 'expanded');
  const [position, setPosition] = useState(readPosition);
  const expanded = wide ? wideExpanded : compactExpanded;
  const contentID = useId();
  const header = useRef<HTMLButtonElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<Drag | null>(null);
  const ignoreClick = useRef(false);

  function toggle() {
    const next = !expanded;
    (wide ? setWideExpanded : setCompactExpanded)(next);
    writePreference(wide ? visibilityKey : compactVisibilityKey, next ? 'expanded' : 'collapsed');
  }

  function positionAt(left: number, top: number, panelBounds: DOMRect) {
    const bounds = area.current!.getBoundingClientRect();
    return {
      x: fraction(left - bounds.left, bounds.width - panelBounds.width),
      y: fraction(top - bounds.top, bounds.height - panelBounds.height),
    };
  }

  function startDrag(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    ignoreClick.current = false;
    if (!expanded || !panel.current) return;
    const bounds = panel.current.getBoundingClientRect();
    drag.current = {
      pointer: event.pointerId,
      start: {x: event.clientX, y: event.clientY},
      offset: {x: event.clientX - bounds.left, y: event.clientY - bounds.top},
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId || !panel.current) return;
    if (!gesture.position && Math.hypot(event.clientX - gesture.start.x, event.clientY - gesture.start.y) < 5) return;
    ignoreClick.current = true;
    gesture.position = positionAt(event.clientX - gesture.offset.x, event.clientY - gesture.offset.y, panel.current.getBoundingClientRect());
    setPosition(gesture.position);
  }

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointer !== event.pointerId) return;
    drag.current = null;
    if (gesture.position) writePreference(positionKey, JSON.stringify(gesture.position));
  }

  function handlePanelKey(event: KeyboardEvent<HTMLElement>) {
    if (!expanded) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      toggle();
      header.current?.focus({preventScroll: true});
      return;
    }
    if (event.target !== header.current || !panel.current) return;
    const directions: Record<string, Position> = {
      ArrowLeft: {x: -16, y: 0},
      ArrowRight: {x: 16, y: 0},
      ArrowUp: {x: 0, y: -16},
      ArrowDown: {x: 0, y: 16},
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const bounds = panel.current.getBoundingClientRect();
    const next = positionAt(bounds.left + direction.x, bounds.top + direction.y, bounds);
    setPosition(next);
    writePreference(positionKey, JSON.stringify(next));
  }

  // Percentages position the panel within its available travel, even after a resize.
  const placement = expanded && position ? {
    left: `${position.x * 100}%`,
    right: 'auto',
    bottom: 'auto',
    top: `${position.y * 100}%`,
    transform: `translate(${-position.x * 100}%, ${-position.y * 100}%)`,
  } satisfies CSSProperties : undefined;

  const compactButton = !wide && !expanded;
  return <div ref={area} className="practice-app-download-area" data-compact={!wide}>
    <aside ref={panel} className="practice-app-download" data-icon-only={compactButton}
      style={placement} aria-label="下载 iPhone App" onKeyDown={handlePanelKey}>
      <button ref={header} type="button" aria-expanded={expanded} aria-controls={contentID}
        aria-label={compactButton ? 'iPhone App 二维码' : undefined}
        aria-keyshortcuts={expanded ? 'ArrowUp ArrowDown ArrowLeft ArrowRight Escape' : undefined}
        title={expanded ? '拖动移动二维码' : compactButton ? 'iPhone App 二维码' : undefined}
        onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag}
        onPointerCancel={endDrag} onLostPointerCapture={endDrag}
        onClick={event => {
          if (event.detail !== 0 && ignoreClick.current) {
            ignoreClick.current = false;
            return;
          }
          toggle();
        }}>
        {compactButton ? <span className="practice-app-download-phone" aria-hidden="true" /> :
          <>iPhone App<span className="practice-app-download-chevron" aria-hidden="true" /></>}
      </button>
      <div id={contentID} className="practice-app-download-content" hidden={!expanded}>
        <a href={appStoreURL} target="_blank" rel="noopener noreferrer" aria-label="在 App Store 下载摄影学英语（新标签页）">
          <img src={`${import.meta.env.BASE_URL}brand/app-store-qr.png`} width="111" height="111" loading="lazy" alt="" />
          <span>App Store 下载</span>
        </a>
      </div>
    </aside>
  </div>;
}
