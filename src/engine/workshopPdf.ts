import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { CompanyProfile, CuttingPart, GeneratedPanel, MelamineColor, Project } from '../types';
import type { CuttingReport } from './cuttingList';
import type { QuoteTotals } from './pdfExport';
import { generateCabinetPanels } from './geometry';
import { BORING_DATUM, BORING_CHECK, hingeBoringLines } from './hingeBoring';
import { optimiseSheets } from './optimiser';
import { buildWorkshopIndex, scopedWorkshopProjects, type WorkshopPart } from './workshopIndex';

const navy = '#082D5B';
const orange = '#F36C0B';
const filename = (name: string) => name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 100) || 'CabinetOra';
const mm = (n: number) => Number.isFinite(n) ? String(Math.round(n * 1000) / 1000) : '?';
const grain = (p: CuttingPart) => p.grain === 'cross' ? 'Width (W)' : p.grain === 'lengthwise' ? 'Length (L)' : 'Unlocked';
const dimension = (p: CuttingPart) => mm(p.widthW) + 'W x ' + mm(p.lengthL) + 'L x ' + mm(p.thickness) + ' mm';
const money = (value: number) => 'R ' + Number(value).toLocaleString('en-ZA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fit(doc: jsPDF, text: string, width: number): string {
  if (doc.getTextWidth(text) <= width) return text;
  let s = text;
  while (s.length && doc.getTextWidth(s + '...') > width) s = s.slice(0, -1);
  return s + '...';
}
function lines(doc: jsPDF, text: string, width: number): string[] {
  return doc.splitTextToSize(text || '-', width) as string[];
}
function header(doc: jsPDF, title: string, sub: string, subWidth = 186) {
  doc.setFillColor(navy);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setFillColor(orange);
  doc.rect(0, 23, 210, 1, 'F');
  doc.setTextColor('#FFFFFF');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(fit(doc, title, 186), 12, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(fit(doc, sub, subWidth), 12, 18);
  doc.setTextColor('#182338');
}
function footers(doc: jsPDF, text: string) {
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor('#64748b');
    doc.setFontSize(8);
    doc.text(fit(doc, text, 156), 12, 290);
    doc.text(i + ' / ' + pages, 198, 290, { align: 'right' });
  }
}

/** A4, ten cut-out labels per sheet; print actual size, not a specific adhesive-stock template. */
export async function exportWorkshopLabels(project: Project, report: CuttingReport) {
  const index = buildWorkshopIndex(report.parts, optimiseSheets(report, project.sheetSettings));
  if (!index.length) throw new Error('No cutting parts to label in the current scope.');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let i = 0;
  for (const entry of index) {
    const p = entry.part;
    for (const copy of entry.copies) {
      if (i > 0 && i % 10 === 0) doc.addPage();
      const x = 9 + (i % 2) * 97;
      const y = 10 + Math.floor(i % 10 / 2) * 55;
      doc.setDrawColor('#a3a3a3');
      doc.roundedRect(x, y, 95, 53, 1.5, 1.5);
      doc.setFillColor(navy);
      doc.rect(x + 1, y + 1, 93, 7, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor('#FFFFFF');
      doc.text(entry.code + ' / ' + copy.number + ' of ' + p.qty, x + 3, y + 6);
      doc.text('CABINETORA', x + 92, y + 6, { align: 'right' });
      doc.setTextColor('#172B45');
      doc.setFontSize(9);
      doc.text(fit(doc, p.name, 65), x + 3, y + 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.3);
      doc.text(fit(doc, p.runName + ' / ' + p.cabinetName, 65), x + 3, y + 17.3);
      doc.text(fit(doc, p.colorCode + ' ' + p.colorName, 65), x + 3, y + 21.5);
      doc.setFontSize(9.2);
      doc.setFont('helvetica', 'bold');
      doc.text(dimension(p), x + 3, y + 27);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(fit(doc, p.boardMaterialLabel + ' / Grain: ' + grain(p), 65), x + 3, y + 32);
      doc.text(fit(doc, 'Edge ' + (p.wlNotation || '-') + ' / ' + (p.physicalEdgeLabels.join(', ') || 'None'), 89), x + 3, y + 37);
      doc.text(fit(doc, 'Edge colour: ' + (p.edgingColorName || '-') + ' / ' + (p.edging.thickness ?? 0) + 'mm', 89), x + 3, y + 41);
      doc.setTextColor(copy.oversized ? '#b91c1c' : '#475569');
      doc.text(fit(doc, copy.oversized ? 'OVERSIZED - DO NOT CUT: ' + copy.sheet : copy.sheet, 89), x + 3, y + 46);
      doc.setFontSize(6.4);
      doc.text(fit(doc, p.partKey + (p.isDoubleBoard ? ' / laminate ply' : '') + (p.grooveSpec ? ' / groove: see cut list' : ''), 89), x + 3, y + 50);
      const qr = await QRCode.toDataURL(copy.qr, { errorCorrectionLevel: 'M', margin: 4, width: 512 });
      doc.addImage(qr, 'PNG', x + 70, y + 9, 23, 23);
      i += 1;
    }
  }
  // Footer is below the last label. Codes Pxxxx are specific to this report scope.
  footers(doc, 'Print at 100% / actual size. Use matching cutting list and assembly pack.');
  doc.save(filename(project.name) + '_Workshop_Labels_A4.pdf');
}

type Pt = [number, number];
type DiagramItem = { entry: WorkshopPart; panel: GeneratedPanel };
function polygon(doc: jsPDF, points: Pt[], fill: string) {
  doc.setFillColor(fill);
  doc.setDrawColor('#475569');
  doc.setLineWidth(0.18);
  doc.lines(points.slice(1).map((p, i) => [p[0] - points[i][0], p[1] - points[i][1]]),
    points[0][0], points[0][1], [1, 1], 'FD', true);
}
function isRectangular(p: GeneratedPanel) {
  return !p.lShape && !p.polygonShape && !p.doorAngleY && !p.isAluminium &&
    !p.hasSinkCutout && !p.hasHobCutout && !p.hasExtractorCutout &&
    [p.x, p.y, p.z, p.w, p.h, p.d].every(Number.isFinite) && p.w > 0 && p.h > 0 && p.d > 0;
}
/** Explode real rectangular geometry about the centre of the cabinet. Schematic only. */
function diagram(doc: jsPDF, entries: DiagramItem[], cx: number, cy: number, cz: number) {
  const cubes = entries.map(({ entry, panel: p }) => {
    const x = p.x + (p.x + p.w / 2 - cx) * 0.55;
    const y = p.y + (p.y + p.h / 2 - cy) * 0.55;
    const z = p.z + (p.z + p.d / 2 - cz) * 0.55;
    const project = (xx: number, yy: number, zz: number): Pt => [xx - 0.52 * zz, -yy + 0.28 * (xx + zz)];
    const a = project(x, y, z + p.d), b = project(x+p.w, y, z+p.d);
    const c = project(x+p.w, y+p.h, z+p.d), d = project(x, y+p.h, z+p.d);
    const e = project(x+p.w, y, z), f = project(x+p.w, y+p.h, z), g = project(x, y+p.h, z);
    return { entry, depth: x + p.w / 2 + z + p.d / 2,
      faces: [[a,b,c,d], [b,e,f,c], [d,c,f,g]] as Pt[][],
      anchor: project(x+p.w/2, y+p.h/2, z+p.d) };
  }).sort((a,b) => a.depth - b.depth);
  const points = cubes.flatMap(c => c.faces.flat());
  const lx = Math.min(...points.map(p => p[0])), hx = Math.max(...points.map(p => p[0]));
  const ly = Math.min(...points.map(p => p[1])), hy = Math.max(...points.map(p => p[1]));
  const scale = Math.min(129 / Math.max(1,hx-lx), 87 / Math.max(1,hy-ly));
  const map = (p: Pt): Pt => [105 + (p[0] - (lx+hx)/2)*scale, 91 + (p[1] - (ly+hy)/2)*scale];
  for (const cube of cubes) {
    const isFront = cube.entry.part.category === 'door' || /drawer_front/i.test(cube.entry.part.partKey);
    const fills = isFront ? ['#f2c396','#cd986e','#ffe0c1'] : ['#dbe5ee','#aab8c6','#eef4f8'];
    cube.faces.forEach((face,i) => polygon(doc, face.map(map), fills[i]));
  }
  // Place callouts in two outside columns to keep labels legible even for thin panels.
  const anchors = cubes.map(c => ({ code: c.entry.code, point: map(c.anchor) }));
  for (const side of ['left','right'] as const) {
    const items = anchors.filter(a => side === 'left' ? a.point[0] <= 105 : a.point[0] > 105)
      .sort((a,b) => a.point[1] - b.point[1]);
    let prevY = 43;
    const column = side === 'left' ? 12 : 178;
    for (const [i,a] of items.entries()) {
      const y = Math.min(134 - (items.length - 1 - i) * 7, Math.max(prevY + 7, a.point[1]));
      prevY = y;
      doc.setLineWidth(0.18);
      doc.setDrawColor('#64748b');
      doc.line(a.point[0], a.point[1], side === 'left' ? column+19 : column, y);
      doc.setFillColor('#FFFFFF');
      doc.setDrawColor(navy);
      doc.roundedRect(column, y - 2.7, 20, 5.5, 0.8, 0.8, 'FD');
      doc.setFontSize(7.8);
      doc.setFont('helvetica','bold');
      doc.setTextColor(navy);
      doc.text(a.code, column+10, y+1.1, { align: 'center' });
    }
  }
}

export function exportAssemblyPack(project: Project, extras: Project[], filterRunId: string,
  report: CuttingReport, colors: MelamineColor[]) {
  const index = buildWorkshopIndex(report.parts, optimiseSheets(report, project.sheetSettings));
  if (!index.length) throw new Error('No cutting parts in the selected scope.');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let page = 0;
  const nextPage = (title: string, sub: string) => {
    if (page++) doc.addPage();
    header(doc, title, sub);
  };
  const used = new Set<string>();
  for (const proj of scopedWorkshopProjects(project, extras, filterRunId)) {
    for (const run of proj.runs) {
      for (const cab of run.cabinets) {
        const prefix = proj.id + '__' + cab.id + '__';
        const rows = index.filter(e => e.part.id.startsWith(prefix) && e.part.runId === run.id);
        if (!rows.length) continue;
        rows.forEach(e => used.add(e.part.id));
        const panels = generateCabinetPanels(cab, run, colors, proj.sheetSettings);
        const panelById = new Map(panels.map(p => [prefix + p.partKey, p]));
        const matching = rows.map(entry => ({ entry, panel: panelById.get(entry.part.id) }));
        const complete = matching.filter((item): item is DiagramItem => Boolean(item.panel && isRectangular(item.panel)));
        const cx = (Math.min(...complete.map(i=>i.panel.x),0) + Math.max(...complete.map(i=>i.panel.x+i.panel.w),cab.width))/2;
        const cy = complete.length ? (Math.min(...complete.map(i=>i.panel.y)) + Math.max(...complete.map(i=>i.panel.y+i.panel.h)))/2 : 0;
        const cz = (Math.min(...complete.map(i=>i.panel.z),0) + Math.max(...complete.map(i=>i.panel.z+i.panel.d),cab.depth))/2;
        const complex = ['corner','corner_wall','grocery_corner','blind_corner'].includes(cab.type);
        // Keep diagrams readable by grouping twelve components per assembly page.
        for (let start=0; start<rows.length; start+=12) {
          const section = rows.slice(start,start+12);
          nextPage('Assembly / ' + cab.name, proj.name + ' / ' + run.name + ' / ' + (Math.floor(start/12)+1) + ' of ' + Math.ceil(rows.length/12));
          doc.setFont('helvetica','bold');
          doc.setFontSize(10);
          doc.text('Carcass: ' + mm(cab.width) + 'W x ' + mm(cab.height) + 'H x ' + mm(cab.depth) + 'D mm',12,32);
          const subset = complete.filter(item => section.includes(item.entry));
          if (!complex && subset.length) {
            diagram(doc, subset, cx, cy, cz);
            doc.setTextColor('#64748b'); doc.setFontSize(8); doc.setFont('helvetica','normal');
            doc.text('Exploded reference - not to scale; geometry offsets shown for identification only.',12,143);
            if (subset.length !== section.length) doc.text('Special or unmatched parts are listed below; use original project geometry.',12,148);
          } else {
            doc.setFont('helvetica','normal'); doc.setFontSize(10);
            doc.text(lines(doc,'Special geometry or no matching rectangular panels. Refer to the original 2D/3D drawing for shapes, machining and fixing positions. The part schedule below matches the cutting report.',180),12,54);
          }
          doc.setFillColor('#edf2f7'); doc.rect(12,154,186,8,'F');
          doc.setTextColor(navy); doc.setFontSize(8.5); doc.setFont('helvetica','bold');
          doc.text('Part / description',14,159.5); doc.text('Qty',126,159.5); doc.text('W x L x T (mm)',141,159.5);
          section.forEach((e,i) => {
            const y=166+i*9.4;
            doc.setFont('helvetica','bold'); doc.setFontSize(8.1); doc.setTextColor('#182338');
            doc.text(fit(doc,e.code+'  '+e.part.name,109),14,y);
            doc.text(String(e.part.qty),128,y);
            doc.text(fit(doc,dimension(e.part).replace(' mm',''),56),141,y);
            doc.setFont('helvetica','normal'); doc.setFontSize(7); doc.setTextColor('#475569');
            doc.text(fit(doc,e.part.colorCode+' / Grain '+grain(e.part)+' / Edge '+e.part.wlNotation,180),14,y+3.6);
            doc.setDrawColor('#e2e8f0'); doc.line(12,y+5.3,198,y+5.3);
          });
        }
      }
    }
  }
  const unmatched = index.filter(e => !used.has(e.part.id));
  for (let start=0;start<unmatched.length;start+=24) {
    nextPage('Remaining report parts',project.name+' / verify project and assembly allocation');
    unmatched.slice(start,start+24).forEach((e,i)=>{
      doc.setFontSize(8.5); doc.setTextColor('#182338');
      doc.text(fit(doc,e.code+' / '+e.part.name+' / '+e.part.cabinetName,180),12,35+i*10);
      doc.setFontSize(7.3);
      doc.text(fit(doc,'Qty '+e.part.qty+' / '+dimension(e.part)+' / '+e.part.colorCode,180),12,39+i*10);
    });
  }
  if (report.hingeSchedule.length) {
    nextPage('Door hinge boring schedule', project.name);
    let y = 34;
    const boringParagraph = (text: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(9);
      doc.setTextColor('#182338');
      for (const line of lines(doc, text, 182)) {
        if (y > 279) {
          nextPage('Door hinge boring (continued)', project.name);
          y = 34;
          doc.setFont('helvetica', bold ? 'bold' : 'normal');
          doc.setFontSize(9);
        }
        doc.text(line, 14, y);
        y += 4.5;
      }
    };
    boringParagraph(BORING_DATUM);
    boringParagraph(BORING_CHECK);
    for (const h of report.hingeSchedule) {
      if (y > 247) { nextPage('Door hinge boring (continued)', project.name); y = 34; }
      y += 3;
      const label = index.find(e => e.part.id === h.boring?.partId)?.code;
      boringParagraph(`${label ? label + ' / ' : ''}${h.boring?.runName ?? ''} / ${h.cabinetName} / ${h.doorLabel}`, true);
      boringParagraph(`${h.qty} x ${h.modelName}`);
      for (const line of hingeBoringLines(h)) boringParagraph(line);
    }
  }
  // Reuse the engine's recorded installation guidance verbatim; no invented hole/screw dimensions.
  if (report.assemblyInstructions.length || report.warnings.length) {
    nextPage('Workshop checks & assembly guidance',project.name);
    let y=34;
    const paragraph = (text: string) => {
      doc.setFontSize(9); doc.setFont('helvetica','normal'); doc.setTextColor('#182338');
      for (const line of lines(doc,text,182)) {
        if (y>279) { nextPage('Workshop checks (continued)',project.name); y=34; doc.setFontSize(9); }
        doc.text(line,14,y); y+=4.5;
      }
      y+=3;
    };
    for (const warning of report.warnings) paragraph('CHECK: '+(warning.cabinetName ? warning.cabinetName+' - ' : '')+warning.message);
    for (const instruction of report.assemblyInstructions) paragraph(instruction);
  }
  footers(doc,'CabinetOra / Verify fixing, machining and clearances against the source design.');
  doc.save(filename(project.name)+'_Workshop_Assembly.pdf');
}

/** Customer-facing quotation: do not disclose raw input costs or profit margin. */
export function exportCustomerQuotation(project: Project, extras: Project[], filterRunId: string,
  totals: QuoteTotals, company?: CompanyProfile) {
  if (![totals.beforeVat,totals.vatAmount,totals.grandTotal].every(v=>Number.isFinite(v)&&v>=0)) {
    throw new Error('Check the quotation cost inputs before export.');
  }
  const doc = new jsPDF({ orientation:'portrait',unit:'mm',format:'a4' });
  const org = company?.organisationName?.trim() || project.costing.businessName || 'CabinetOra';
  const scopes = scopedWorkshopProjects(project,extras,filterRunId);
  let y=0;
  function begin(first=false) {
    if(!first)doc.addPage();
    header(doc,'QUOTATION',org, 142);
    y=33;
  }
  begin(true);
  if (company?.logoDataUrl && /^data:image\/(png|jpe?g|webp);base64,/i.test(company.logoDataUrl)) {
    try {
      const fmt = /^data:image\/png/i.test(company.logoDataUrl) ? 'PNG' : /^data:image\/webp/i.test(company.logoDataUrl) ? 'WEBP' : 'JPEG';
      const img = doc.getImageProperties(company.logoDataUrl);
      const scale = Math.min(23/img.width,18/img.height);
      doc.addImage(company.logoDataUrl,fmt,184-img.width*scale,3,img.width*scale,img.height*scale);
    } catch { /* Logo is optional. */ }
  }
  function line(text:string, bold=false) {
    doc.setFont('helvetica',bold?'bold':'normal'); doc.setFontSize(10);
    for(const s of lines(doc,text,184)){
      if(y>274){begin();doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(10);}
      doc.setTextColor('#182338');doc.text(s,13,y);y+=5.2;
    }
  }
  const issued=new Date();
  const valid=new Date(issued);valid.setDate(valid.getDate()+Math.max(0,project.costing.quoteValidityDays||0));
  line('Issued: '+issued.toLocaleDateString('en-ZA')+'   |   Valid until: '+valid.toLocaleDateString('en-ZA'));
  if(company) for(const text of [company.details,company.phone,company.email])if(text)line(text);
  y+=3;
  line('Prepared for: '+(project.clientName||'Valued client'),true);
  if(project.clientPhone)line('Phone: '+project.clientPhone);
  if(project.clientEmail)line('Email: '+project.clientEmail);
  if(project.projectLocation)line('Site: '+project.projectLocation);
  y+=5; line('Project scope',true);
  for(const p of scopes){
    line(p.name,true);
    for(const run of p.runs){
      line('  '+run.name+' - '+run.cabinets.length+' cabinet unit(s)');
      for (const cab of run.cabinets) line('    '+cab.name+' ('+mm(cab.width)+'W x '+mm(cab.height)+'H x '+mm(cab.depth)+'D mm)');
    }
  }
  if(y>216)begin();
  y+=7;
  doc.setFillColor('#edf2f7');doc.rect(12,y-3,186,8,'F');
  doc.setFont('helvetica','bold');doc.setFontSize(10);doc.setTextColor(navy);
  doc.text('Quoted scope',14,y+2);doc.text('ZAR',196,y+2,{align:'right'});y+=14;
  function amount(label:string,value:number){
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.setTextColor('#182338');
    doc.text(label,14,y);doc.text(money(value),196,y,{align:'right'});y+=8;
  }
  amount('Cabinet manufacture and configured services',totals.beforeVat);
  if(project.costing.includeVat)amount('VAT ('+project.costing.vatPercent+'%)',totals.vatAmount);
  doc.setFillColor(navy);doc.rect(12,y-4,186,12,'F');
  doc.setTextColor('#FFFFFF');doc.setFont('helvetica','bold');doc.setFontSize(12);
  doc.text('TOTAL QUOTED',15,y+3);doc.text(money(totals.grandTotal),195,y+3,{align:'right'});
  y+=18;
  // Project notes can contain private workshop information. Do not export them to clients.
  line('Final board finishes, site dimensions and installation scope to be confirmed before manufacture.');
  footers(doc,'Customer quotation / '+org);
  doc.save(filename(project.name)+'_Customer_Quote_ZAR.pdf');
}
