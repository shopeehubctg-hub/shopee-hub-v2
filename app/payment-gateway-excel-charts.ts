import { CFB } from "xlsx";
import type { PaymentCount } from "./payment-gateway-model.mjs";

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
const drawing = "http://schemas.openxmlformats.org/drawingml/2006";
const prefix = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const wrap = (body: string) => `<Relationships xmlns="${pkg}">${body}</Relationships>`;
const relation = (id: number, type: string, target: string) =>
  `<Relationship Id="rId${id}" Type="${office}/${type}" Target="${target}"/>`;

type Chart = { title: string; rows: PaymentCount[]; startRow: number };

function chartXml({ title, rows, startRow }: Chart) {
  const colors = ["C0504D", "9BBB59", "8064A2", "4BACC6", "DF873D", "4F81BD"];
  const points = rows.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:spPr><a:solidFill><a:srgbClr val="${colors[i % colors.length]}"/></a:solidFill></c:spPr></c:dPt>`).join("");
  const cache = (pick: (row: PaymentCount) => string | number) => `<c:ptCount val="${rows.length}"/>`
    + rows.map((row, i) => `<c:pt idx="${i}"><c:v>${escape(String(pick(row)))}</c:v></c:pt>`).join("");
  const last = startRow + rows.length - 1;
  const labels = `<c:strRef><c:f>'Payment Gateway'!$A$${startRow}:$A$${last}</c:f><c:strCache>${cache(row => row.label)}</c:strCache></c:strRef>`;
  const counts = `<c:numRef><c:f>'Payment Gateway'!$B$${startRow}:$B$${last}</c:f><c:numCache><c:formatCode>General</c:formatCode>${cache(row => row.orders)}</c:numCache></c:numRef>`;
  return `<c:chartSpace xmlns:c="${drawing}/chart" xmlns:a="${drawing}/main"><c:chart>
    <c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${escape(title)}</a:t></a:r></a:p></c:rich></c:tx></c:title>
    <c:plotArea><c:layout/><c:doughnutChart><c:varyColors val="1"/>
    <c:ser><c:idx val="0"/><c:order val="0"/>${points}<c:cat>${labels}</c:cat><c:val>${counts}</c:val></c:ser>
    <c:holeSize val="55"/></c:doughnutChart></c:plotArea>
    <c:legend><c:legendPos val="r"/></c:legend><c:plotVisOnly val="1"/>
    </c:chart></c:chartSpace>`;
}

function anchor(chart: Chart, index: number) {
  const id = index + 1, left = 4 + index * 9;
  const cell = (kind: string, col: number, row: number) =>
    `<xdr:${kind}><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${kind}>`;
  return `<xdr:twoCellAnchor>${cell("from", left, 4)}${cell("to", left + 9, 23)}
    <xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${escape(chart.title)}"/>
    <xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
    <a:graphic><a:graphicData uri="${drawing}/chart"><c:chart r:id="rId${id}"/></a:graphicData></a:graphic>
    </xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
}

export function addPaymentDoughnuts(buffer: ArrayBuffer, charts: Chart[]) {
  if (!charts.length) return new Uint8Array(buffer);
  // This single-sheet export has no drawings yet. Add the native, editable chart parts to its XLSX package.
  const archive = CFB.read(Buffer.from(buffer), { type: "buffer" });
  const add = (name: string, body: string) => CFB.utils.cfb_add(archive, name, Buffer.from(prefix + body));
  const edit = (name: string, closing: string, part: string) => {
    const file = CFB.find(archive, "/" + name);
    if (!file?.content) throw new Error("Missing XLSX component");
    const xml = Buffer.from(file.content).toString("utf8");
    if (!xml.includes(closing)) throw new Error("Unexpected XLSX component");
    CFB.utils.cfb_add(archive, name, Buffer.from(xml.replace(closing, part + closing)));
  };
  const override = (name: string, type: string) =>
    `<Override PartName="/xl/${name}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`;
  const chartName = (index: number) => `charts/chart${index + 1}.xml`;
  edit("[Content_Types].xml", "</Types>", override("drawings/drawing1.xml", "drawing")
    + charts.map((_, index) => override(chartName(index), "drawingml.chart")).join(""));
  edit("xl/worksheets/sheet1.xml", "</worksheet>", `<drawing xmlns="${main}" xmlns:r="${office}" r:id="rId1"/>`);
  add("xl/worksheets/_rels/sheet1.xml.rels", wrap(relation(1, "drawing", "../drawings/drawing1.xml")));
  add("xl/drawings/drawing1.xml", `<xdr:wsDr xmlns:xdr="${drawing}/spreadsheetDrawing" xmlns:a="${drawing}/main" xmlns:c="${drawing}/chart" xmlns:r="${office}">${charts.map(anchor).join("")}</xdr:wsDr>`);
  add("xl/drawings/_rels/drawing1.xml.rels", wrap(charts.map((_, index) => relation(index + 1, "chart", "../" + chartName(index))).join("")));
  charts.forEach((chart, index) => add("xl/" + chartName(index), chartXml(chart)));
  return new Uint8Array(CFB.write(archive, { type: "buffer", fileType: "zip", compression: true }));
}
