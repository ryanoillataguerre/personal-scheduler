"use client";

/** The planning fields of the Settings form, as the text the inputs hold. */
export interface PlanningFields {
  graceMin: string;
  bufferMin: string;
  horizonDays: string;
  deadlineCushionHours: string;
  /** "" for no alert, otherwise minutes before the block. */
  reminderMin: string;
  zone: string;
}

const ALERTS: [string, string][] = [
  ["", "No alert"],
  ["0", "When it starts"],
  ["5", "5 minutes before"],
  ["10", "10 minutes before"],
  ["15", "15 minutes before"],
];

/** The Planning card on the Settings page. */
export function PlanningCard({
  fields: f,
  onChange,
}: {
  fields: PlanningFields;
  onChange: (change: Partial<PlanningFields>) => void;
}) {
  return (
    <>
      <h2>Planning</h2>
      <div className="card">
        <label htmlFor="s-grace">Count a block as missed after</label>
        <div className="unit">
          <input
            id="s-grace"
            name="graceMin"
            type="number"
            inputMode="numeric"
            min={0}
            max={720}
            value={f.graceMin}
            onChange={(e) => onChange({ graceMin: e.target.value })}
          />
          <span>min</span>
        </div>
        <p className="hint">
          Time you get after a block ends to mark it done. After that it goes
          back in the queue and is planned again.
        </p>
        <div className="row">
          <div>
            <label htmlFor="s-buf">Gap between blocks</label>
            <div className="unit">
              <input
                id="s-buf"
                name="bufferMin"
                type="number"
                inputMode="numeric"
                min={0}
                max={120}
                step={5}
                value={f.bufferMin}
                onChange={(e) => onChange({ bufferMin: e.target.value })}
              />
              <span>min</span>
            </div>
          </div>
          <div>
            <label htmlFor="s-days">Plan ahead</label>
            <div className="unit">
              <input
                id="s-days"
                name="horizonDays"
                type="number"
                inputMode="numeric"
                min={1}
                max={60}
                value={f.horizonDays}
                onChange={(e) => onChange({ horizonDays: e.target.value })}
              />
              <span>days</span>
            </div>
          </div>
        </div>
        <label htmlFor="s-cushion">Finish deadline work early by</label>
        <div className="unit">
          <input
            id="s-cushion"
            name="deadlineCushionHours"
            type="number"
            inputMode="numeric"
            min={0}
            max={336}
            value={f.deadlineCushionHours}
            onChange={(e) => onChange({ deadlineCushionHours: e.target.value })}
          />
          <span>h</span>
        </div>
        <p className="hint">
          A task with a deadline is planned to finish this long before
          it&apos;s due. When that&apos;s at risk, it moves ahead of everything
          else. Set 0 to cut it as close as the deadline itself.
        </p>
        <label htmlFor="s-alert">Phone alert for each block</label>
        <select
          id="s-alert"
          name="reminderMin"
          value={f.reminderMin}
          onChange={(e) => onChange({ reminderMin: e.target.value })}
        >
          {/* A saved value that is not one of the choices is still shown. */}
          {!ALERTS.some(([value]) => value === f.reminderMin) && (
            <option value={f.reminderMin}>{f.reminderMin} minutes before</option>
          )}
          {ALERTS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label htmlFor="s-zone">Time zone</label>
        <input
          id="s-zone"
          name="zone"
          type="text"
          value={f.zone}
          onChange={(e) => onChange({ zone: e.target.value })}
          autoCapitalize="none"
          autoComplete="off"
        />
      </div>
    </>
  );
}
