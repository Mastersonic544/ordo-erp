import { useRef, useState } from 'react';
import { countStock, money, type Product, type Stock } from '../../../packages/contracts/model';
import { db, time, useTask, type Session } from '../../../packages/contracts/ui';
import type { useFeed } from '../../../packages/contracts/ui';

type RecentCounts = ReturnType<typeof useFeed>['feed']['stockCounts'];

export function StockItem({
  item, stock, session, online, recent,
}: {
  item: Product;
  stock: Stock;
  session: Session;
  online: boolean;
  recent: RecentCounts;
}) {
  const [base, setBase] = useState<Stock>();
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [review, setReview] = useState(false);
  const [notice, setNotice] = useState('');
  const id = useRef('');
  const task = useTask();

  return (
    <div className="stack">
      <h1>{item.name}</h1>
      <p className="quiet">{[item.barcode,item.category].filter(Boolean).join(' · ')}</p>
      <dl className="detail">
        <dt>On hand</dt><dd>{stock.quantity} {item.unit}</dd>
        <dt>Low-stock threshold</dt><dd>{stock.threshold}</dd>
        <dt>Selling price</dt><dd>{money(item.price, session.business)}</dd>
      </dl>
      {notice && <p role="status" className="ok">{notice}</p>}
      {!base
        ? (
          <button
            className="primary"
            disabled={!online}
            onClick={() => {
              setBase(stock);
              setQuantity(String(stock.quantity));
              setReason('');
              setReview(false);
              setNotice('');
              task.clear();
              id.current = crypto.randomUUID();
            }}
          >
            Start physical count
          </button>
        ) : (
          <form
            className="panel count stack"
            onSubmit={e => {
              e.preventDefault();
              if (!review) { setReview(true); return; }
              void task.run(async () => {
                await countStock(db, session.bid, session.user.uid, base, Number(quantity), reason, id.current);
                setBase(undefined);
                setNotice('Count posted.');
              });
            }}
          >
            <h2>{review ? 'Review adjustment' : 'Physical count'}</h2>
            <label>
              Counted quantity
              <input
                required
                readOnly={review}
                type="number"
                min="0"
                max="1000000"
                step="1"
                value={quantity}
                onChange={e => setQuantity(e.target.value)}
              />
            </label>
            <label>
              Reason
              <textarea
                required
                readOnly={review}
                minLength={3}
                maxLength={240}
                value={reason}
                onChange={e => setReason(e.target.value)}
              />
            </label>
            {review && (
              <p>
                Adjustment {Number(quantity) - base.quantity > 0 ? '+' : ''}{Number(quantity) - base.quantity} {item.unit}
              </p>
            )}
            {base.version !== stock.version && (
              <p className="error" role="alert">Stock changed. Cancel and start a new count.</p>
            )}
            {task.message && <p className="error" role="alert">{task.message}</p>}
            <div className="row spread">
              <button type="button" disabled={task.busy} onClick={() => setBase(undefined)}>Cancel</button>
              <button
                className="primary"
                disabled={!online || task.busy || base.version !== stock.version || Number(quantity) === base.quantity}
              >
                {review ? 'Post adjustment' : 'Review'}
              </button>
            </div>
          </form>
        )}
      <section className="section lines">
        <h2>Recent adjustments</h2>
        {recent.length
          ? recent.map(c => (
            <div className="head row between" key={c.id}>
              <span>{c.reason}<br /><small>{time(c.createdAt, session.business)}</small></span>
              <strong>{c.prior} → {c.quantity}</strong>
            </div>
          ))
          : <p className="empty">No physical count adjustments.</p>}
      </section>
    </div>
  );
}
