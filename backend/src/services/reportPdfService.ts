import PDFDocument from 'pdfkit';
import { PortalAccess } from './portalAccess';
import { getReport } from './reportService';
import { ConflictError } from '../utils/errors';
import { organiserName } from './projectAccess';

// Report approved (design: Report Review 9, chapter leader Reports "coming later"): Download PDF.
// Same sections as the read-only project report in the portal. Portal only, never sent to Volunteers.

const day = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' }) : '';
const num = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('en-GB'));

export async function reportPdf(access: PortalAccess, projectId: string): Promise<{ filename: string; pdf: Buffer }> {
  const page = await getReport(access, projectId);
  const r = page.report;
  if (!r || r.status !== 'APPROVED') throw new ConflictError('The PDF is ready once the report is approved.');

  const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Project report: ${page.project.title ?? ''}`, Author: 'Zero Plastic Movement' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const navy = '#082E45';
  const ink = '#111111';
  const muted = '#555555';
  const heading = (t: string) => {
    doc.moveDown(1.2).fillColor(navy).font('Helvetica-Bold').fontSize(13).text(t);
    doc.moveDown(0.3).fillColor(ink).font('Helvetica').fontSize(10.5);
  };
  const row = (label: string, value: string) => {
    doc.font('Helvetica-Bold').text(`${label}: `, { continued: true }).font('Helvetica').text(value);
  };

  doc.fillColor(navy).font('Helvetica-Bold').fontSize(18).text('Zero Plastic Movement');
  doc.fillColor(muted).font('Helvetica').fontSize(9).text('Project report');
  doc.moveDown(1.5);
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(16).text(page.project.title ?? 'Project');
  doc.font('Helvetica').fontSize(10.5).fillColor(muted);
  doc.text(
    [organiserName(page.project), day(page.project.startAt), page.project.locationName].filter(Boolean).join(' · '),
  );
  doc.text(`Report approved on ${day(r.approvedAt)}`);
  doc.fillColor(ink);

  const a = page.attendance.counts;
  heading('Impact');
  row('Plastic collected', r.plasticKg != null ? `${num(r.plasticKg)} kg` : '—');
  row('Bags', num(r.bags));
  row('Volunteer hours', num(a.volunteerHours));
  row('Volunteers attended', `${num(a.attended + a.leftEarly)} (${num(a.leftEarly)} left early, ${num(a.noShow)} no-show)`);
  row('People reached', num(r.peopleReached));
  if (r.wasteSentTo) row('Waste sent to', r.wasteSentTo);

  if (r.spending.length) {
    heading('Spending');
    for (const s of r.spending) doc.text(`•  ${s.party}: LKR ${num(Number(s.amount) || 0)}${s.gave ? ` (${s.gave})` : ''}`, { indent: 8 });
    row('Total', `LKR ${num(r.spendingTotal)}`);
  }
  if (page.project.partners.length) {
    heading('Partners');
    doc.text(page.project.partners.join(', '));
  }
  if (r.highlights) {
    heading('Summary');
    doc.text(r.highlights, { align: 'justify' });
  }
  if (r.problems) {
    heading('Problems and lessons');
    doc.text(r.problems, { align: 'justify' });
  }
  const links = [...r.links.social, ...r.links.blog, ...r.links.press];
  if (links.length) {
    heading('Links');
    for (const l of links) doc.fillColor('#1a56db').text(l, { link: l, underline: true });
    doc.fillColor(ink);
  }
  const quotes = page.feedback.items.filter((f) => f.highlighted && f.comment);
  if (page.feedback.count || quotes.length) {
    heading('Volunteer feedback');
    if (page.feedback.average != null) row('Average rating', `${page.feedback.average} out of 5 (${page.feedback.count} answers)`);
    for (const q of quotes.slice(0, 6)) doc.moveDown(0.3).font('Helvetica-Oblique').text(`“${q.comment}” — ${q.name}`).font('Helvetica');
  }
  doc.moveDown(2).fillColor(muted).fontSize(8).text('Generated from the Zero Plastic Movement portal. Numbers are as approved by the District Director.');
  doc.end();
  const slug = (page.project.title ?? 'project').replace(/[^\w-]+/g, '-').slice(0, 60);
  return { filename: `report-${slug}.pdf`, pdf: await done };
}
