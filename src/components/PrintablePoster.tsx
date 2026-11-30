import { Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { StationSnapshot } from '../shared/types';

interface PrintablePosterProps {
  station: StationSnapshot;
  joinUrl: string;
  onClose: () => void;
}

export function PrintablePoster({ station, joinUrl, onClose }: PrintablePosterProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Wall Poster"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="no-print flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Printable Wall Poster
            </h2>
            <p className="text-xs text-slate-500">
              Print or save as PDF to place at your reception desk or waiting area.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close printable poster"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-8 text-center">
          <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8">
            <div className="text-sm font-medium text-slate-500">{station.category}</div>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900">
              {station.name}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Scan to join the digital queue — no app download or signup required.
            </p>

            <div className="mx-auto mt-6 inline-flex rounded-2xl border border-slate-200 bg-white p-5">
              <QRCodeSVG value={joinUrl} size={236} level="M" />
            </div>

            <div className="mt-6 border-t border-slate-200 pt-5">
              <div className="text-xs font-medium text-slate-500">
                Can&apos;t scan? Visit QueueR and enter code
              </div>
              <div className="mt-1 font-mono text-4xl font-bold tracking-[0.22em] text-slate-900 tabular-nums">
                {station.joinCode}
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-4 border-t border-slate-200 pt-5 text-left">
              <div>
                <div className="font-mono text-xs font-semibold text-blue-700">01</div>
                <div className="mt-0.5 text-xs font-semibold text-slate-900">Scan QR Code</div>
                <div className="mt-0.5 text-xs text-slate-500">Get your serial number instantly.</div>
              </div>
              <div>
                <div className="font-mono text-xs font-semibold text-blue-700">02</div>
                <div className="mt-0.5 text-xs font-semibold text-slate-900">Add Your Details</div>
                <div className="mt-0.5 text-xs text-slate-500">Help the desk verify your turn.</div>
              </div>
              <div>
                <div className="font-mono text-xs font-semibold text-blue-700">03</div>
                <div className="mt-0.5 text-xs font-semibold text-slate-900">Wait Comfortably</div>
                <div className="mt-0.5 text-xs text-slate-500">Get alerted live when called.</div>
              </div>
            </div>

            <div className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-400">
              Powered by QueueR · All customer ticket details are automatically wiped when the session closes.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
