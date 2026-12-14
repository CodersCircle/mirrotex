// Hugeicons (free set) → inline SVG strings. https://hugeicons.com
import { AndroidIcon, AppleIcon, ArrowDown01Icon, ArrowExpand01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUp01Icon, Bug01Icon, Camera01Icon, Cancel01Icon, CircleIcon, ClipboardIcon, Coffee01Icon, CommandLineIcon, Copy01Icon, CropIcon, Cursor01Icon, Delete02Icon, Download01Icon, File01Icon, Film01Icon, Folder01Icon, FolderOpenIcon, Fullscreen, Globe02Icon, Image01Icon, KeyboardIcon, LaptopPhoneSyncIcon, Link01Icon, LockPasswordIcon, Moon02Icon, MoreVerticalIcon, PaintBoardIcon, PlayIcon, RecordIcon, Refresh01Icon, RotateClockwiseIcon, ScreenShareIcon, ScrollVerticalIcon, Search01Icon, Sent02Icon, Settings01Icon, SmartPhone01Icon, SquareIcon, StopIcon, Sun01Icon, Tick02Icon, TouchInteraction01Icon, Upload04Icon, Video01Icon, ViewOffIcon, VolumeHighIcon, VolumeLowIcon, Wifi01Icon } from '@hugeicons/core-free-icons';
const H = { AndroidIcon, AppleIcon, ArrowDown01Icon, ArrowExpand01Icon, ArrowLeft01Icon, ArrowRight01Icon, ArrowUp01Icon, Bug01Icon, Camera01Icon, Cancel01Icon, CircleIcon, ClipboardIcon, Coffee01Icon, CommandLineIcon, Copy01Icon, CropIcon, Cursor01Icon, Delete02Icon, Download01Icon, File01Icon, Film01Icon, Folder01Icon, FolderOpenIcon, Fullscreen, Globe02Icon, Image01Icon, KeyboardIcon, LaptopPhoneSyncIcon, Link01Icon, LockPasswordIcon, Moon02Icon, MoreVerticalIcon, PaintBoardIcon, PlayIcon, RecordIcon, Refresh01Icon, RotateClockwiseIcon, ScreenShareIcon, ScrollVerticalIcon, Search01Icon, Sent02Icon, Settings01Icon, SmartPhone01Icon, SquareIcon, StopIcon, Sun01Icon, Tick02Icon, TouchInteraction01Icon, Upload04Icon, Video01Icon, ViewOffIcon, VolumeHighIcon, VolumeLowIcon, Wifi01Icon };

const MAP = {
  camera: 'Camera01Icon', crop: 'CropIcon', video: 'Video01Icon', clipboard: 'ClipboardIcon', settings: 'Settings01Icon',
  more: 'MoreVerticalIcon', back: 'ArrowLeft01Icon', home: 'CircleIcon', recents: 'SquareIcon', volup: 'VolumeHighIcon', voldown: 'VolumeLowIcon',
  lock: 'LockPasswordIcon', phone: 'SmartPhone01Icon', globe: 'Globe02Icon', sun: 'Sun01Icon', moon: 'Moon02Icon', coffee: 'Coffee01Icon',
  touch: 'TouchInteraction01Icon', folder: 'FolderOpenIcon', bug: 'Bug01Icon', terminal: 'CommandLineIcon', upload: 'Upload04Icon',
  trash: 'Delete02Icon', copy: 'Copy01Icon', close: 'Cancel01Icon', down: 'ArrowDown01Icon', eyeoff: 'ViewOffIcon', send: 'Sent02Icon',
  stop: 'StopIcon', tick: 'Tick02Icon', sync: 'LaptopPhoneSyncIcon', screen: 'ScreenShareIcon', refresh: 'Refresh01Icon', link: 'Link01Icon',
  keyboard: 'KeyboardIcon', image: 'Image01Icon', download: 'Download01Icon', palette: 'PaintBoardIcon', ruler: 'ArrowExpand01Icon', frame: 'Fullscreen',
  scroll: 'ScrollVerticalIcon', chevright: 'ArrowRight01Icon', cursor: 'Cursor01Icon', reset: 'RotateClockwiseIcon', apple: 'AppleIcon', android: 'AndroidIcon',
  wifi: 'Wifi01Icon', play: 'PlayIcon', film: 'Film01Icon', search: 'Search01Icon', up: 'ArrowUp01Icon', rec: 'RecordIcon', folder2: 'Folder01Icon', file: 'File01Icon',
};
const kebab = (k) => k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());

export function icon(name, size = 20, sw) {
  size = Math.round(size * 1.25); // bigger icons everywhere
  const data = H[MAP[name]];
  if (!data) return `<span class="missing-icon" title="${name}"></span>`;
  const kids = data.map(([tag, attrs]) => {
    const a = Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => `${kebab(k)}="${k === 'strokeWidth' && sw ? sw : v}"`).join(' ');
    return `<${tag} ${a}/>`;
  }).join('');
  return `<svg class="hi" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">${kids}</svg>`;
}
export const missingIcons = () => Object.entries(MAP).filter(([, v]) => !H[v]).map(([k, v]) => k + ':' + v);
