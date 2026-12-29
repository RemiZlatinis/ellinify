import { CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { el } from "@/i18n/el";
import type { CheckItemStatus, CheckReportView } from "@/lib/contracts";
import { gameCopy } from "./copy";

const STATUS_ICON: Record<CheckItemStatus, LucideIcon> = {
  ok: CircleCheck,
  warn: TriangleAlert,
  fail: CircleX,
  info: Info,
};

const STATUS_ARIA: Record<CheckItemStatus, string> = {
  ok: el.a11y.statusOk,
  warn: el.a11y.statusWarn,
  fail: el.a11y.statusFail,
  info: el.a11y.statusInfo,
};

export interface CheckSummaryProps {
  report: CheckReportView;
}

/** Check report heading, summary line and item list with status icons. */
export function CheckSummary({ report }: CheckSummaryProps) {
  return (
    <section className="game-check" aria-label={el.a11y.checkReport}>
      <h3 className="game-check__heading">{gameCopy.install.checkHeading}</h3>
      <p className={report.ok ? "game-check__summary" : "game-check__summary game-check__summary--issues"}>
        {report.ok ? gameCopy.install.checkAllOk : gameCopy.install.checkIssues}
      </p>
      <ul className="game-check__list">
        {report.items.map((item) => {
          const Icon = STATUS_ICON[item.status];
          const label = item.labelEl || gameCopy.checkLabels[item.id] || item.id;
          return (
            <li key={item.id} className={`game-check__item game-check__item--${item.status}`}>
              <span className="game-check__icon" role="img" aria-label={STATUS_ARIA[item.status]}>
                <Icon size={18} aria-hidden="true" />
              </span>
              <div className="game-check__content">
                <span className="game-check__label">{label}</span>
                <span className="game-check__status">{el.status.check[item.status]}</span>
                {item.detailEl && <span className="game-check__detail">{item.detailEl}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
