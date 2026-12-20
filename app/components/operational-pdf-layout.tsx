import type {ReactNode} from 'react';
import FrameLayout from './frame-layout';
import '../operational-pdf-skin.css';

/** Visual family for these signed-in operational modules; no data or access decisions here. */
export default function OperationalPdfLayout({children}: {children: ReactNode}) {
  return <FrameLayout><div className="operational-pdf-skin">{children}</div></FrameLayout>;
}
