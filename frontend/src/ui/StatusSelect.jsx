import { STATUSES } from '../format.js';

export default function StatusSelect({ value, onChange, disabled }) {
  return (
    <select className="status-select" data-status={value} value={value} disabled={disabled} aria-label="Статус" onChange={(e) => onChange(e.target.value)}>
      {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
    </select>
  );
}
