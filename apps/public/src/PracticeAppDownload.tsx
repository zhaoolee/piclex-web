import {useId, useState} from 'react';
import {appStoreURL} from './AppStoreLink';
import {readPreference, writePreference} from './storage';
import './practice-app-download.css';

const visibilityKey = 'piclex-web.practice-app-download';

export default function PracticeAppDownload() {
  const [expanded, setExpanded] = useState(() => readPreference(visibilityKey) !== 'collapsed');
  const contentID = useId();

  function toggle() {
    const next = !expanded;
    setExpanded(next);
    writePreference(visibilityKey, next ? 'expanded' : 'collapsed');
  }

  return <aside className="practice-app-download" aria-label="下载 iPhone App">
    <button type="button" aria-expanded={expanded} aria-controls={contentID} onClick={toggle}>
      iPhone App<span className="practice-app-download-chevron" aria-hidden="true" />
    </button>
    <div id={contentID} hidden={!expanded}>
      <a href={appStoreURL} target="_blank" rel="noopener noreferrer" aria-label="在 App Store 下载摄影学英语（新标签页）">
        <img src={`${import.meta.env.BASE_URL}brand/app-store-qr.png`} width="111" height="111" loading="lazy" alt="" />
        <span>App Store 下载</span>
      </a>
    </div>
  </aside>;
}
