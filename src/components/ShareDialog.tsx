import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Link2, Share2, CalendarPlus, CalendarSync, FileJson, Printer, ClipboardCopy } from 'lucide-react';
import type { Trip } from '../types';
import { Modal } from './ui';
import { toast } from '../store';
import { exportICS, exportTripsJSON, shareLink, tripAsText } from '../lib/exporters';
import { copyText } from '../lib/utils';
import { calendarFeed, inviteLink, useSync } from '../lib/sync';

export default function ShareDialog({ trip, open, onClose, onPrint }: { trip: Trip; open: boolean; onClose: () => void; onPrint: () => void }) {
  const [link, setLink] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  // 함께 쓰기: 복사본이 아니라 같은 일정에 들어오는 초대 링크를 준다
  const shared = useSync((s) => s.mode === 'shared');

  useEffect(() => {
    if (!open) return;
    const l = shared ? inviteLink() : shareLink(trip);
    setLink(l);
    setQr(null);
    if (l.length < 2800) {
      QRCode.toDataURL(l, { errorCorrectionLevel: 'L', margin: 1, width: 360 })
        .then(setQr)
        .catch(() => setQr(null));
    }
  }, [open, trip, shared]);

  // 캘린더 구독 주소 (함께 쓰기에서만: 서버가 일정을 내보낸다)
  const [feed, setFeed] = useState<{ https: string; webcal: string; google: string } | null>(null);
  const [feedErr, setFeedErr] = useState('');
  useEffect(() => {
    if (!open || !shared) return;
    let alive = true;
    setFeedErr('');
    calendarFeed(trip.id)
      .then((f) => alive && setFeed(f))
      .catch((e) => alive && setFeedErr((e as Error).message));
    return () => {
      alive = false;
    };
  }, [open, shared, trip.id]);

  const nativeShare = async () => {
    try {
      await navigator.share(
        shared
          ? { title: trip.title, text: `${trip.title} 같이 짜요! 링크로 들어와서 이름만 정하면 돼요.`, url: link }
          : { title: trip.title, text: `${trip.title} 여행 일정`, url: link },
      );
    } catch {
      /* 취소 */
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={shared ? '친구 초대 · 내보내기' : '공유 · 내보내기'}>
      <div className="space-y-5">
        <div>
          <p className="mb-1 text-sm font-bold">{shared ? '친구 초대' : '링크로 공유'}</p>
          <p className="mb-2 text-xs text-slate-500">
            {shared
              ? '이 링크로 들어오면 같은 일정을 함께 보고 고칠 수 있어요. 처음 들어올 때 이름만 정하면 돼요. 같이 가는 친구에게만 보내 주세요.'
              : '링크에 일정 전체가 담겨요. 받은 사람이 열면 자기 앱에 복사본이 생겨요. (내 휴대폰으로 옮길 때도 쓰세요)'}
          </p>
          <div className="flex gap-2">
            <button
              className="btn-primary flex-1"
              onClick={async () => {
                await copyText(link);
                toast('링크를 복사했어요', 'success');
              }}
            >
              <Link2 size={16} /> 링크 복사
            </button>
            {'share' in navigator && (
              <button className="btn-outline" onClick={nativeShare}>
                <Share2 size={16} /> 공유
              </button>
            )}
          </div>
          {qr ? (
            <div className="mt-3 flex items-center gap-3 rounded-2xl bg-slate-50 p-3 dark:bg-slate-800/60">
              <img src={qr} alt="공유 QR 코드" className="h-28 w-28 rounded-lg bg-white p-1" />
              <p className="text-xs text-slate-500">
                {shared ? '휴대폰 카메라로 찍으면 바로 함께 쓰기로 들어와요.' : '휴대폰 카메라로 찍으면 이 일정이 바로 열려요.'}
              </p>
            </div>
          ) : (
            link && <p className="mt-2 text-xs text-slate-400">일정이 커서 QR 대신 링크를 보내 주세요.</p>
          )}
        </div>

        {shared && (
          <div>
            <p className="mb-1 text-sm font-bold">휴대폰 캘린더에 구독</p>
            <p className="mb-2 text-xs text-slate-500">
              일정을 고치면 각자 휴대폰 캘린더에도 자동으로 바뀌어요. 예약번호는 넣지 않아요. 구글 캘린더는 컴퓨터에서 한 번 추가하면 휴대폰에도 떠요(반영까지 몇 시간 걸릴 수 있어요).
            </p>
            {feed ? (
              <div className="grid grid-cols-2 gap-2">
                <a className="btn-outline" href={feed.webcal}>
                  <CalendarSync size={16} /> 아이폰 캘린더
                </a>
                <a className="btn-outline" href={feed.google} target="_blank" rel="noreferrer">
                  <CalendarSync size={16} /> 구글 캘린더
                </a>
                <button
                  className="col-span-2 text-xs text-slate-500 underline-offset-2 hover:underline"
                  onClick={async () => {
                    await copyText(feed.https);
                    toast('구독 주소를 복사했어요. 다른 캘린더 앱의 "URL로 추가"에 붙여 넣으세요', 'success');
                  }}
                >
                  다른 캘린더 앱용 구독 주소 복사
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-400">{feedErr || '구독 주소를 만드는 중…'}</p>
            )}
          </div>
        )}

        <div>
          <p className="mb-2 text-sm font-bold">내보내기</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              className="btn-outline justify-start"
              onClick={async () => {
                await copyText(tripAsText(trip));
                toast('일정을 텍스트로 복사했어요. 메신저에 붙여넣으세요.', 'success');
              }}
            >
              <ClipboardCopy size={16} /> 텍스트 복사
            </button>
            <button className="btn-outline justify-start" onClick={() => exportICS(trip)}>
              <CalendarPlus size={16} /> 캘린더(.ics)
            </button>
            <button className="btn-outline justify-start" onClick={() => exportTripsJSON([trip], trip.title)}>
              <FileJson size={16} /> 백업(JSON)
            </button>
            <button
              className="btn-outline justify-start"
              onClick={() => {
                onClose();
                setTimeout(onPrint, 200);
              }}
            >
              <Printer size={16} /> 인쇄 · PDF
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
