import { useEffect, useState } from 'react';
import { ArrowUpRight, Download, FileArchive, Monitor, Smartphone } from 'lucide-react';
import { platform } from '../core/native.ts';
import { sheet } from '../core/navigation.ts';
import { sizeOf } from '../core/time.ts';
import { latestRelease } from '../network/site.ts';
import { Badge, Btn, Row } from '../ui/common.tsx';

const releases = 'https://github.com/IcebearHound/MindGap/releases';

async function getInstallers(signal: AbortSignal) {
  const response = await fetch(latestRelease, {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  });
  if (!response.ok) throw Error('无法读取发行版');
  const { tag_name: tag, assets, draft, prerelease } = await response.json();
  if (draft || prerelease || typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag))
    throw Error('未知发行版');
  const version = tag.slice(1);
  const android = {
    name: `MindGap-Android-${version}.apk`,
    title: 'Android 安装包',
    detail: 'APK · Android 9 及以上',
    icon: Smartphone,
  };
  const windows = [
    {
      name: `MindGap-Windows-x64-${version}-Setup.exe`,
      title: 'Windows 安装版',
      detail: 'EXE · Windows 10 / 11 x64',
      icon: Monitor,
    },
    {
      name: `MindGap-Windows-x64-${version}.zip`,
      title: 'Windows 解压版',
      detail: 'ZIP · Windows 10 / 11 x64',
      icon: FileArchive,
    },
  ];
  const choices = /Android/i.test(navigator.userAgent) ? [android, ...windows] : [...windows, android];
  // Only link to known filenames in this repository, never to URLs supplied in release metadata.
  const files = choices.map((item) => {
    const asset = assets.find((a: { name: string }) => a.name === item.name);
    if (asset?.state !== 'uploaded' || !Number.isSafeInteger(asset.size) || asset.size <= 0)
      throw Error('安装包不完整');
    return { ...item, url: `${releases}/download/${tag}/${item.name}`, size: sizeOf(asset.size) };
  });
  return { version, files };
}

function Downloads() {
  const [release, setRelease] = useState<Awaited<ReturnType<typeof getInstallers>> | null>();
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    getInstallers(controller.signal).then(setRelease, () => setRelease(null));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, []);
  return (
    <div className="stack">
      <div className="between wrap">
        {release ? (
          <Badge tone="iris">知隙 {release.version} · 体验版</Badge>
        ) : (
          <span role="status" className="small-text sub">
            {release === null ? '未能获取安装包，请到 GitHub 下载。' : '正在获取最新版本…'}
          </span>
        )}
        <a className="link row" href={releases + '/latest'} target="_blank" rel="noreferrer">
          GitHub 最新版 <ArrowUpRight size={16} />
        </a>
      </div>
      {release && (
        <div>
          {release.files.map(({ title, detail, url, icon: Icon, size }) => (
            <a className="item-row client-file" href={url} key={url} target="_blank" rel="noreferrer">
              <span className="row-icon">
                <Icon size={20} />
              </span>
              <span className="item-text">
                <b>{title}</b>
                <small>
                  {detail} · {size}
                </small>
              </span>
              <Download size={18} />
            </a>
          ))}
        </div>
      )}
      <small className="sub">Windows 体验版未签名，Android 使用开发签名。升级前请在「资料接力」备份。</small>
    </div>
  );
}

export function ClientDownload({ row = false }: { row?: boolean }) {
  if (platform !== 'web') return null;
  const open = () => sheet('下载客户端', <Downloads />, 's');
  return row ? (
    <Row icon={Download} title="下载客户端" sub="Windows · Android" onClick={open} />
  ) : (
    <Btn
      className="desktop-only client-download"
      icon={Download}
      small
      tone="soft"
      onClick={open}
      aria-haspopup="dialog"
    >
      下载客户端
    </Btn>
  );
}
