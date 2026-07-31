const BASE = `
  font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  font-size: 14px;
  line-height: 1.6;
  color: #0f172a;
`;

function shell(content: string): string {
  return `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>邮件</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;${BASE}">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:4px;">
        ${content}
      </table>
      <p style="margin-top:24px;font-size:12px;color:#94a3b8;text-align:center;">
        此邮件由系统自动发送，请勿直接回复。
      </p>
    </td></tr>
  </table>
</body>
</html>`;
}

function header(title: string, subtitle?: string): string {
  return `
    <tr><td style="padding:28px 32px 20px;">
      <p style="margin:0 0 4px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#64748b;">${subtitle ?? '系统通知'}</p>
      <h1 style="margin:0;font-size:20px;font-weight:600;color:#0f172a;letter-spacing:-.01em;">${title}</h1>
    </td></tr>
    <tr><td style="padding:0 32px;"><hr style="border:none;border-top:1px solid #e2e8f0;margin:0;" /></td></tr>
  `;
}

function kv(label: string, value: string): string {
  return `
    <tr>
      <td style="padding:8px 0;font-size:13px;color:#64748b;white-space:nowrap;vertical-align:top;">${label}</td>
      <td style="padding:8px 0 8px 16px;font-size:13px;color:#0f172a;font-weight:500;word-break:break-word;">${value}</td>
    </tr>
  `;
}

// ── WhatsApp 故障告警 ─────────────────────────────────────────────────────────

const FAULT_COLOR: Record<string, string> = {
  meta_global:       '#dc2626',
  vps_network:       '#ea580c',
  account_rate_limit:'#d97706',
  permission_ban:    '#dc2626',
};

// Inline SVG icons — external CDN is blocked by email CSP; Outlook ignores SVG (acceptable for admin alerts)
function svgWarning(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-3px;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
}

function svgClock(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-3px;"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
}

function svgBan(color: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-3px;"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>`;
}

function faultIcon(faultType: string | undefined, color: string): string {
  switch (faultType) {
    case 'account_rate_limit': return svgClock(color);
    case 'permission_ban':     return svgBan(color);
    default:                   return svgWarning(color);
  }
}

export function alertEmail(opts: {
  faultLabel: string;
  faultType?: string;
  errorCode?: string | null;
  errorMessage?: string | null;
  durationMinutes: number;
  detectedAt: string;
}): string {
  const { faultLabel, faultType, errorCode, errorMessage, durationMinutes, detectedAt } = opts;
  const color = FAULT_COLOR[faultType ?? ''] ?? '#dc2626';
  const icon  = faultIcon(faultType, color);

  const badgeStyle = `display:inline-block;padding:3px 10px;border-radius:3px;font-size:12px;font-weight:600;background:${color}18;color:${color};`;

  return shell(`
    ${header('WhatsApp API 告警', '故障通知')}
    <tr><td style="padding:24px 32px 0;">
      <p style="margin:0 0 20px;font-size:13px;color:#475569;">
        ${icon}&nbsp; 检测到持续故障，已持续 <strong>${durationMinutes} 分钟</strong>，请尽快排查。
      </p>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        ${kv('故障类型', `<span style="${badgeStyle}">${faultLabel}</span>`)}
        ${kv('错误代码', errorCode || '—')}
        ${kv('错误信息', errorMessage || '—')}
        ${kv('检测时间', detectedAt)}
        ${kv('持续时长', `${durationMinutes} 分钟`)}
      </table>
    </td></tr>
    <tr><td style="padding:24px 32px 0;"><hr style="border:none;border-top:1px solid #e2e8f0;margin:0;" /></td></tr>
    <tr><td style="padding:20px 32px 28px;">
      <p style="margin:0;font-size:13px;color:#64748b;">
        请登录后台查看详细健康日志，确认故障范围并联系相关服务商。
      </p>
    </td></tr>
  `);
}

// ── Meta 广告日报 ─────────────────────────────────────────────────────────────

export function metaReportEmail(opts: {
  startDate: string;
  endDate: string;
  recordCount: number;
}): string {
  const { startDate, endDate, recordCount } = opts;
  return shell(`
    ${header('Meta 广告日报', '数据报告')}
    <tr><td style="padding:24px 32px 0;">
      <p style="margin:0 0 20px;font-size:13px;color:#475569;">
        您好，以下为本次 Meta 广告报告的基本信息，详细数据请见附件 CSV 文件。
      </p>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        ${kv('报告周期', `${startDate} &ndash; ${endDate}`)}
        ${kv('数据条数', `${recordCount.toLocaleString()} 条`)}
        ${kv('包含字段', '账号名、花费、曝光、点击、线索、转化、CPL、CTR、CPC、ROAS')}
        ${kv('备注', '数据含近期历史更新，若与前次报告有差异属正常现象')}
      </table>
    </td></tr>
    <tr><td style="padding:24px 32px 0;"><hr style="border:none;border-top:1px solid #e2e8f0;margin:0;" /></td></tr>
    <tr><td style="padding:20px 32px 28px;">
      <p style="margin:0;font-size:13px;color:#64748b;">
        附件已附上完整 CSV 数据，可直接在 Excel 或数据分析工具中打开。
      </p>
    </td></tr>
  `);
}

// ── 每日线索日报 ──────────────────────────────────────────────────────────────

export function leadsReportEmail(opts: {
  date: string;
  recordCount: number;
  filename: string;
}): string {
  const { date, recordCount, filename } = opts;
  return shell(`
    ${header('每日线索日报', '数据报告')}
    <tr><td style="padding:24px 32px 0;">
      <p style="margin:0 0 20px;font-size:13px;color:#475569;">
        您好，以下为 ${date} 的客户线索汇总，详细数据请见附件。
      </p>
      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
        ${kv('报告日期', date)}
        ${kv('线索条数', `${recordCount.toLocaleString()} 条`)}
        ${kv('文件名', filename)}
        ${kv('包含字段', '对话ID、客户、手机号、状态、标签、首条/末条消息、意向、SKU、负责人')}
      </table>
    </td></tr>
    <tr><td style="padding:24px 32px 0;"><hr style="border:none;border-top:1px solid #e2e8f0;margin:0;" /></td></tr>
    <tr><td style="padding:20px 32px 28px;">
      <p style="margin:0;font-size:13px;color:#64748b;">
        附件已附上完整 CSV，建议导入 CRM 或跟进工具后处理。
      </p>
    </td></tr>
  `);
}
