import PDFDocument from 'pdfkit';
import { PortalAccess } from '../portalAccess';
import { ConflictError } from '../../utils/errors';
import { clubResult } from './evaluationService';
import { NATIONAL_ORGANISER } from '../projectAccess';

// Official evaluation report PDF (ZPERS section 24), in ZeroPlastic colours. Only for published
// results (the national team can also download an approved, unpublished one to check it).

export const BADGE_COLOURS: Record<string, string> = {
  DIAMOND: '#1E9BD7',
  PLATINUM: '#6B7A90',
  GOLD: '#C9971C',
  SILVER: '#8A8D93',
  BRONZE: '#A8652B',
  STANDARD: '#4C762A',
  IMPROVEMENT_REQUIRED: '#C46A00',
  UNSATISFACTORY: '#D63A2A',
};
const NAVY = '#082E45';
const LIME = '#8BBA35';
const INK = '#1A1A1A';
const MUTED = '#5A6470';

const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : '—');
const num = (v: unknown, dp = 2) => (v === null || v === undefined || v === '' ? '—' : Number(v).toFixed(dp).replace(/\.00$/, ''));

export async function resultPdf(access: PortalAccess, projectId: string): Promise<{ filename: string; pdf: Buffer }> {
  const data = await clubResult(access, projectId);
  if (!('result' in data) || !data.result) throw new ConflictError('The evaluation report is available once the result is approved and published.');
  const r = data.result;
  const p = data.project!;
  const fw = data.framework!;
  const band = fw.classifications.find((b) => b.key === r.classification);
  const colour = BADGE_COLOURS[r.classification] ?? NAVY;

  const doc = new PDFDocument({ size: 'A4', margin: 48, bufferPages: true, info: { Title: `Project Excellence evaluation ${r.referenceNo}`, Author: 'Zero Plastic Movement' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width;
  const left = 48;
  const width = W - 96;

  // Header band
  doc.rect(0, 0, W, 92).fill(NAVY);
  doc.rect(0, 92, W, 4).fill(LIME);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(18).text('Zero Plastic Movement', left, 26);
  doc.font('Helvetica').fontSize(11).fillColor('#CAEE4C').text('Project Excellence Rating System · Official evaluation report', left, 50);
  doc.fillColor('#FFFFFF').fontSize(9).text(`Reference ${r.referenceNo}`, left, 68, { width, align: 'right' });
  if (!data.published) doc.fillColor('#FFB4A9').text('APPROVED, NOT YET PUBLISHED', left, 26, { width, align: 'right' });

  // Project details
  let y = 116;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text(p.title ?? 'Project', left, y, { width: width - 150 });
  y = doc.y + 4;
  const facts: Array<[string, string]> = [
    ['University and club', [p.club?.university, p.club?.name].filter(Boolean).join(' · ') || NATIONAL_ORGANISER],
    ['District', [p.district?.name, p.province].filter(Boolean).join(', ') || '—'],
    ['Category', p.category ? (data.framework ? p.category : p.category) : '—'],
    ['Project completed', day(p.endAt)],
    ['Evaluation date', day(r.approvedAt)],
    ['Framework', `Version ${fw.version}`],
  ];
  doc.font('Helvetica').fontSize(9);
  for (const [k, v] of facts) {
    doc.fillColor(MUTED).text(k, left, y, { continued: true, width: width - 150 }).fillColor(INK).text(`   ${v}`);
    y = doc.y + 1;
  }

  // Score circle and badge
  const cx = W - 48 - 60;
  const cy = 170;
  doc.lineWidth(10).strokeColor('#E8F1F6').circle(cx, cy, 46).stroke();
  const pct = Math.max(0, Math.min(1, r.finalScore / 100));
  if (pct > 0) {
    const start = -Math.PI / 2;
    const end = start + pct * 2 * Math.PI;
    const steps = Math.max(2, Math.round(pct * 80));
    doc.lineWidth(10).strokeColor(colour);
    doc.moveTo(cx + 46 * Math.cos(start), cy + 46 * Math.sin(start));
    for (let i = 1; i <= steps; i++) {
      const a = start + ((end - start) * i) / steps;
      doc.lineTo(cx + 46 * Math.cos(a), cy + 46 * Math.sin(a));
    }
    doc.stroke();
  }
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text(num(r.finalScore), cx - 46, cy - 14, { width: 92, align: 'center' });
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('out of 100', cx - 46, cy + 8, { width: 92, align: 'center' });
  doc.roundedRect(cx - 62, cy + 58, 124, 34, 6).fill(colour);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(11).text(band?.name ?? r.classification, cx - 62, cy + 63, { width: 124, align: 'center' });
  doc.font('Helvetica').fontSize(8).text(band?.label ?? '', cx - 62, cy + 77, { width: 124, align: 'center' });

  y = Math.max(y, cy + 100) + 10;
  const heading = (t: string) => {
    if (y > doc.page.height - 120) {
      doc.addPage();
      y = 48;
    }
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(12).text(t, left, y);
    doc.moveTo(left, doc.y + 2).lineTo(left + width, doc.y + 2).lineWidth(0.5).strokeColor('#C9D6DF').stroke();
    y = doc.y + 8;
  };

  // Pillars
  heading('Five-pillar performance');
  for (const pl of r.pillarResults as Array<{ key: string; name: string; maxMarks: number; earned: string; percent: number | null }>) {
    doc.font('Helvetica').fontSize(9).fillColor(INK).text(`${pl.key}. ${pl.name}`, left, y, { width: 220 });
    doc.text(`${num(pl.earned)} / ${pl.maxMarks}`, left + 220, y, { width: 60, align: 'right' });
    const bx = left + 296;
    const bw = width - 296 - 40;
    doc.rect(bx, y + 1, bw, 8).fill('#E8F1F6');
    doc.rect(bx, y + 1, (bw * (pl.percent ?? 0)) / 100, 8).fill(LIME);
    doc.fillColor(INK).text(`${num(pl.percent, 0)}%`, bx + bw + 4, y, { width: 36, align: 'right' });
    y += 16;
  }
  y += 6;

  // Criteria
  heading('All fifteen criteria');
  doc.font('Helvetica-Bold').fontSize(8).fillColor(MUTED);
  doc.text('Criterion', left, y).text('Max', left + 300, y, { width: 40, align: 'right' }).text('Rating /10', left + 345, y, { width: 60, align: 'right' }).text('Marks', left + 410, y, { width: 50, align: 'right' });
  y += 12;
  doc.font('Helvetica').fontSize(8.5);
  for (const c of r.criterionResults as Array<{ key: string; name: string; maxMarks: number; rating: number | null; weighted: string | null }>) {
    if (y > doc.page.height - 70) {
      doc.addPage();
      y = 48;
    }
    doc.fillColor(INK).text(`${c.key.replace('C', '')}. ${c.name}`, left, y, { width: 295 });
    doc.text(String(c.maxMarks), left + 300, y, { width: 40, align: 'right' });
    doc.text(num(c.rating), left + 345, y, { width: 60, align: 'right' });
    doc.text(num(c.weighted), left + 410, y, { width: 50, align: 'right' });
    y += 13;
  }
  if (r.shortNoticeMarks) {
    doc.text('Sent less than 7 days before the event', left, y).text(`-${r.shortNoticeMarks}`, left + 410, y, { width: 50, align: 'right' });
    y += 13;
  }
  doc.font('Helvetica-Bold').text('Official score', left, y).text(num(r.finalScore), left + 410, y, { width: 50, align: 'right' });
  y += 20;

  // Impact and Volunteers
  const impacts = (data.impacts ?? []).filter((i) => i.actual !== null || i.qualitativeResult);
  if (impacts.length) {
    heading('Key impact statistics');
    doc.font('Helvetica').fontSize(8.5).fillColor(INK);
    for (const i of impacts.slice(0, 12)) {
      const v = i.actual !== null ? `${num(i.actual)} ${i.unit ?? ''}` : i.qualitativeResult;
      const t = i.target !== null ? ` (target ${num(i.target)})` : '';
      doc.text(`• ${i.name}: ${v}${t} · ${String(i.dataType).toLowerCase().replace('_', '-')}${i.verification === 'VERIFIED' ? ', verified' : ''}`, left, y, { width });
      y = doc.y + 2;
    }
    y += 6;
  }
  const v = data.volunteers;
  if (v) {
    heading('Volunteer statistics');
    const s = v.stats as Record<string, number | null>;
    const m = v.metrics as Record<string, { value: number | null } | number | null>;
    const val = (x: unknown) => (x && typeof x === 'object' && 'value' in (x as object) ? (x as { value: number | null }).value : (x as number | null));
    doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(
      [
        `Volunteers attended: ${s.attendedVolunteers ?? 'Not available'}`,
        `Volunteer hours: ${s.volunteerHours ?? 'Not available'}`,
        `Active contribution rate: ${val(m.activeContributionRate) ?? 'Not available'}${val(m.activeContributionRate) !== null ? '%' : ''}`,
        `Internal participation rate: ${val(m.internalParticipationRate) ?? 'Not available'}${val(m.internalParticipationRate) !== null ? '%' : ''}`,
      ].join('   ·   '),
      left,
      y,
      { width },
    );
    y = doc.y + 12;
  }

  const list = (title: string, items: string[]) => {
    heading(title);
    doc.font('Helvetica').fontSize(9).fillColor(INK);
    items.forEach((t, i) => {
      doc.text(`${i + 1}. ${t}`, left, y, { width });
      y = doc.y + 3;
    });
    y += 6;
  };
  list('Key strengths', r.strengths);
  list('Areas for improvement', r.improvements);
  heading('Overall comments');
  doc.font('Helvetica').fontSize(9).fillColor(INK).text(r.overallComments, left, y, { width });
  y = doc.y + 10;
  heading('Recommendations for future projects');
  doc.font('Helvetica').fontSize(9).fillColor(INK).text(r.recommendations, left, y, { width });
  y = doc.y + 10;
  const fu = data.followUps ?? [];
  if (fu.length) {
    heading('Follow-up requirements');
    doc.font('Helvetica').fontSize(8.5).fillColor(INK);
    for (const f of fu) {
      doc.text(`• ${f.activity}${f.dueDate ? `, due ${day(f.dueDate)}` : ''}${f.responsible ? `, ${f.responsible}` : ''} (${String(f.status).toLowerCase().replace('_', ' ')})`, left, y, { width });
      y = doc.y + 2;
    }
  }

  // Footer on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(
      `Zero Plastic Movement · Project Excellence Rating System · ${r.referenceNo} · ${r.evaluatorCount} independent evaluator${r.evaluatorCount === 1 ? '' : 's'} · page ${i + 1} of ${range.count}`,
      left,
      doc.page.height - 36,
      { width, align: 'center', lineBreak: false },
    );
  }
  doc.end();
  const safe = (p.title ?? 'project').replace(/[^\w-]+/g, '-').slice(0, 40);
  return { filename: `excellence-${safe}-${r.referenceNo}.pdf`, pdf: await done };
}
