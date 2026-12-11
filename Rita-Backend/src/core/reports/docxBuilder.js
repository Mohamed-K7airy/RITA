import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

/**
 * Pure Word (.docx) builder with bilingual EN/AR & RTL bidirectional support (Architecture §2).
 */
export const buildDocxBuffer = async (payload) => {
  const isRtl = payload.locale === "ar";
  const alignment = isRtl ? AlignmentType.RIGHT : AlignmentType.LEFT;

  const makeParagraph = (text, options = {}) =>
    new Paragraph({
      bidirectional: isRtl,
      alignment,
      ...options,
      children: [
        new TextRun({
          text: String(text),
          rightToLeft: isRtl,
          bold: Boolean(options.bold),
        }),
      ],
    });

  const children = [
    makeParagraph(
      isRtl
        ? `تقرير ريتا التحليلي — ${payload.business.name}`
        : `Rita Verified Business Report — ${payload.business.name}`,
      { heading: HeadingLevel.HEADING_1 },
    ),
    makeParagraph(
      isRtl
        ? `القطاع: ${payload.business.niche} | العملة: ${payload.business.baseCurrency}`
        : `Niche: ${payload.business.niche} | Currency: ${payload.business.baseCurrency}`,
    ),
  ];

  for (const section of payload.sections || []) {
    children.push(
      makeParagraph(
        isRtl
          ? `النموذج: ${section.model} (${section.modelVersion})`
          : `Model: ${section.model} (${section.modelVersion})`,
        { heading: HeadingLevel.HEADING_2 },
      ),
    );

    const rows = [
      new TableRow({
        children: [
          new TableCell({
            children: [makeParagraph(isRtl ? "المؤشر" : "Metric", { bold: true })],
          }),
          new TableCell({
            children: [makeParagraph(isRtl ? "القيمة" : "Value", { bold: true })],
          }),
          new TableCell({
            children: [makeParagraph(isRtl ? "المصدر" : "Provenance", { bold: true })],
          }),
        ],
      }),
      ...(section.metrics || []).map(
        (m) =>
          new TableRow({
            children: [
              new TableCell({ children: [makeParagraph(m.key)] }),
              new TableCell({ children: [makeParagraph(m.value)] }),
              new TableCell({ children: [makeParagraph(m.provenance)] }),
            ],
          }),
      ),
    ];

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        visuallyRightToLeft: isRtl,
        rows,
      }),
    );
  }

  if (payload.actionPlan?.steps?.length) {
    children.push(
      makeParagraph(
        isRtl ? "خطة العمل (3 خطوات)" : "Action Plan (Top 3 Steps)",
        { heading: HeadingLevel.HEADING_2 },
      ),
    );

    for (const step of payload.actionPlan.steps) {
      children.push(
        makeParagraph(`${step.order}. ${step.title} [${step.status}]`, {
          bold: true,
        }),
      );
      if (step.description) {
        children.push(makeParagraph(step.description));
      }
    }
  }

  const doc = new Document({
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
};

export default buildDocxBuffer;
