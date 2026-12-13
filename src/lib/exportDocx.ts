import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import {
  formatDocumentDate,
  type GeneratedDocumentDraft,
} from './documentGenerator';
import {
  DEFAULT_WORKSPACE_SETTINGS,
  type WorkspaceSettings,
} from './types';

const INK_PRIMARY = '292A27';
const INK_SECONDARY = '5E5F57';
const INK_MUTED = '777870';
const ACCENT_SLATE = '4A6785';
const ACCENT_UNCLEAR = '8A6218';
const BORDER_HAIRLINE = 'E8E6DE';
const FILL_WARM = 'F6F5F0';
const FILL_UNCLEAR = 'FDF5E7';
const FONT_NAME = 'Inter';

function sectionHeading(number: number, label: string, pageBreakBefore = false): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    pageBreakBefore,
    keepNext: true,
    spacing: { before: pageBreakBefore ? 0 : 320, after: 120 },
    border: {
      bottom: {
        color: BORDER_HAIRLINE,
        space: 6,
        style: BorderStyle.SINGLE,
        size: 6,
      },
    },
    children: [
      new TextRun({
        text: `${number}. ${label}`,
        font: FONT_NAME,
        size: 26, // 13pt
        bold: true,
        color: INK_PRIMARY,
      }),
    ],
  });
}

function bodyParagraphs(text: string, fallback: string, muted = false): Paragraph[] {
  const clean = text.trim() || fallback;
  return clean.split(/\r?\n/).map(
    (line) =>
      new Paragraph({
        spacing: { before: 40, after: 100, line: 300 },
        children: [
          new TextRun({
            text: line,
            font: FONT_NAME,
            size: 21, // 10.5pt
            color: muted ? INK_MUTED : INK_PRIMARY,
            italics: muted,
          }),
        ],
      })
  );
}

function buildMetadataTable(
  draft: GeneratedDocumentDraft,
  unresolvedLabel: string
): Table {
  const rows: Array<[string, string]> = [
    ['Client organization', draft.clientOrganization.trim() || unresolvedLabel],
    ['Primary contact', draft.primaryContact.trim() || unresolvedLabel],
    ['Client approval', draft.clientApproval.trim() || unresolvedLabel],
  ];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    },
    rows: rows.map(
      ([label, value]) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 32, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, fill: FILL_WARM },
              margins: { top: 100, bottom: 100, left: 140, right: 140 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: label,
                      font: FONT_NAME,
                      size: 19,
                      bold: true,
                      color: INK_SECONDARY,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 68, type: WidthType.PERCENTAGE },
              margins: { top: 100, bottom: 100, left: 140, right: 140 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: value,
                      font: FONT_NAME,
                      size: 20,
                      color:
                        value.toLowerCase() === unresolvedLabel.toLowerCase()
                          ? INK_MUTED
                          : INK_PRIMARY,
                      italics: value.toLowerCase() === unresolvedLabel.toLowerCase(),
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
    ),
  });
}

function buildDeliverablesTable(
  draft: GeneratedDocumentDraft,
  unresolvedLabel: string
): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: 28, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, fill: FILL_WARM },
        margins: { top: 100, bottom: 100, left: 140, right: 140 },
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: 'Role / Section',
                font: FONT_NAME,
                size: 19,
                bold: true,
                color: INK_SECONDARY,
              }),
            ],
          }),
        ],
      }),
      new TableCell({
        width: { size: 72, type: WidthType.PERCENTAGE },
        shading: { type: ShadingType.CLEAR, fill: FILL_WARM },
        margins: { top: 100, bottom: 100, left: 140, right: 140 },
        children: [
          new Paragraph({
            children: [
              new TextRun({
                text: 'Confirmed deliverables',
                font: FONT_NAME,
                size: 19,
                bold: true,
                color: INK_SECONDARY,
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const dataRows = draft.roleDeliverables.map((role) => {
    const cleanRoleText = role.text.trim() || unresolvedLabel;
    const isUnconfirmed =
      role.isEmpty || cleanRoleText.toLowerCase() === unresolvedLabel.toLowerCase();
    const lines = cleanRoleText.split(/\r?\n/).filter((l) => l.trim().length > 0);

    return new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: 28, type: WidthType.PERCENTAGE },
          margins: { top: 110, bottom: 110, left: 140, right: 140 },
          children: [
            new Paragraph({
              children: [
                new TextRun({
                  text: role.sectionName,
                  font: FONT_NAME,
                  size: 20,
                  bold: true,
                  color: INK_PRIMARY,
                }),
              ],
            }),
            ...(role.assigneeName
              ? [
                  new Paragraph({
                    spacing: { before: 40 },
                    children: [
                      new TextRun({
                        text: role.assigneeName,
                        font: FONT_NAME,
                        size: 18,
                        color: INK_MUTED,
                      }),
                    ],
                  }),
                ]
              : []),
          ],
        }),
        new TableCell({
          width: { size: 72, type: WidthType.PERCENTAGE },
          margins: { top: 110, bottom: 110, left: 140, right: 140 },
          children:
            lines.length > 0
              ? lines.map(
                  (line) =>
                    new Paragraph({
                      spacing: { after: 60, line: 280 },
                      children: [
                        new TextRun({
                          text: isUnconfirmed ? line : `• ${line}`,
                          font: FONT_NAME,
                          size: 20,
                          color: isUnconfirmed ? INK_MUTED : INK_PRIMARY,
                          italics: isUnconfirmed,
                        }),
                      ],
                    })
                )
              : [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: unresolvedLabel,
                        font: FONT_NAME,
                        size: 20,
                        color: INK_MUTED,
                        italics: true,
                      }),
                    ],
                  }),
                ],
        }),
      ],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: BORDER_HAIRLINE },
    },
    rows: [headerRow, ...dataRows],
  });
}

/**
 * Builds a real, professionally formatted .docx Blob from the live edited
 * GeneratedDocumentDraft using the `docx` npm package.
 *
 * Strictly excludes the internal "N requirements not reviewed" top-bar note,
 * and omits the "Definition of done" section unless explicitly supplied.
 */
export async function buildDocxBlob(
  draft: GeneratedDocumentDraft,
  settings: Partial<WorkspaceSettings> = {}
): Promise<Blob> {
  const companyName =
    settings.companyName?.trim() ||
    settings.workspaceName?.trim() ||
    DEFAULT_WORKSPACE_SETTINGS.companyName;
  const unresolvedLabel =
    settings.unresolvedLabel?.trim() || DEFAULT_WORKSPACE_SETTINGS.unresolvedLabel;
  const footerText =
    settings.footerText?.trim() || `Prepared by ${companyName} · Requirements specification`;
  const dateLabel = formatDocumentDate(
    new Date(),
    settings.dateFormat ?? DEFAULT_WORKSPACE_SETTINGS.dateFormat
  );

  const children: Array<Paragraph | Table> = [];

  // Masthead / Project title
  children.push(
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({
          text: `${companyName.toUpperCase()}  ·  PROJECT REQUIREMENTS SPECIFICATION`,
          font: FONT_NAME,
          size: 17,
          bold: true,
          color: ACCENT_SLATE,
        }),
      ],
    }),
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: draft.projectTitle.trim() || unresolvedLabel,
          font: FONT_NAME,
          size: 40, // 20pt
          bold: true,
          color: INK_PRIMARY,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 220 },
      children: [
        new TextRun({
          text: `Prepared by ${companyName} on ${dateLabel}  ·  Client status: Not sent`,
          font: FONT_NAME,
          size: 19,
          color: INK_MUTED,
        }),
      ],
    }),
    // Disclaimer callout
    new Paragraph({
      spacing: { before: 40, after: 220, line: 280 },
      shading: { type: ShadingType.CLEAR, fill: FILL_WARM },
      border: {
        left: { style: BorderStyle.SINGLE, size: 14, color: ACCENT_SLATE, space: 10 },
      },
      indent: { left: 160, right: 120 },
      children: [
        new TextRun({
          text: 'Note on confirmation status: ',
          font: FONT_NAME,
          size: 19,
          bold: true,
          color: INK_PRIMARY,
        }),
        new TextRun({
          text: `Items listed under Confirmed requirements were explicitly stated in client sources and do not constitute formal client sign-off. Anything not established by a source is marked "${unresolvedLabel}". Unresolved items are listed separately and are not agreed requirements.`,
          font: FONT_NAME,
          size: 19,
          color: INK_SECONDARY,
        }),
      ],
    })
  );

  // 1. Client information
  children.push(
    sectionHeading(1, 'Client information'),
    buildMetadataTable(draft, unresolvedLabel)
  );

  // 2. Project overview
  children.push(
    sectionHeading(2, 'Project overview'),
    ...bodyParagraphs(draft.projectOverview, unresolvedLabel)
  );

  // 3. Scope of work
  children.push(
    sectionHeading(3, 'Scope of work'),
    ...bodyParagraphs(draft.scopeOfWork, unresolvedLabel)
  );

  // 4. Confirmed requirements
  children.push(sectionHeading(4, 'Confirmed requirements'));
  if (draft.confirmedRequirements.length === 0) {
    children.push(...bodyParagraphs('', unresolvedLabel, true));
  } else {
    for (const item of draft.confirmedRequirements) {
      children.push(
        new Paragraph({
          keepNext: Boolean(item.description),
          spacing: { before: 100, after: 40, line: 280 },
          bullet: { level: 0 },
          children: [
            new TextRun({
              text: item.title.trim(),
              font: FONT_NAME,
              size: 21,
              bold: true,
              color: INK_PRIMARY,
            }),
            new TextRun({
              text: `  [Source: ${item.sourceCitation.trim() || 'Client source'}]`,
              font: FONT_NAME,
              size: 18,
              color: INK_MUTED,
            }),
          ],
        })
      );
      if (item.description.trim()) {
        children.push(
          new Paragraph({
            spacing: { after: 80, line: 280 },
            indent: { left: 360 },
            children: [
              new TextRun({
                text: item.description.trim(),
                font: FONT_NAME,
                size: 20,
                color: INK_SECONDARY,
              }),
            ],
          })
        );
      }
    }
  }

  // 5. Role-based deliverables
  children.push(sectionHeading(5, 'Role-based deliverables'));
  if (draft.roleDeliverables.length === 0) {
    children.push(...bodyParagraphs('', unresolvedLabel, true));
  } else {
    children.push(buildDeliverablesTable(draft, unresolvedLabel));
  }

  // 6. Constraints and deadlines
  children.push(
    sectionHeading(6, 'Constraints and deadlines'),
    ...bodyParagraphs(
      draft.constraintsAndDeadlines,
      unresolvedLabel,
      draft.constraintsAndDeadlines.trim().toLowerCase() ===
        unresolvedLabel.toLowerCase()
    )
  );

  // 7. Unresolved decisions (start cleanly on a new page)
  children.push(
    new Paragraph({ children: [new PageBreak()] }),
    sectionHeading(7, 'Unresolved decisions'),
    new Paragraph({
      spacing: { after: 140, line: 280 },
      shading: { type: ShadingType.CLEAR, fill: FILL_UNCLEAR },
      border: {
        left: { style: BorderStyle.SINGLE, size: 12, color: ACCENT_UNCLEAR, space: 10 },
      },
      indent: { left: 160, right: 120 },
      children: [
        new TextRun({
          text: 'The items below were mentioned in sources without clear definition or remain undecided. They are NOT agreed requirements and require client confirmation before implementation.',
          font: FONT_NAME,
          size: 19,
          color: ACCENT_UNCLEAR,
        }),
      ],
    })
  );

  if (draft.unresolvedDecisions.length === 0) {
    children.push(...bodyParagraphs('', unresolvedLabel, true));
  } else {
    for (const item of draft.unresolvedDecisions) {
      children.push(
        new Paragraph({
          keepNext: Boolean(item.detail),
          spacing: { before: 100, after: 40, line: 280 },
          bullet: { level: 0 },
          children: [
            new TextRun({
              text: item.title.trim(),
              font: FONT_NAME,
              size: 21,
              bold: true,
              color: INK_PRIMARY,
            }),
            ...(item.sourceCitation.trim()
              ? [
                  new TextRun({
                    text: `  (${item.sourceCitation.trim()})`,
                    font: FONT_NAME,
                    size: 18,
                    color: INK_MUTED,
                  }),
                ]
              : []),
          ],
        })
      );
      if (item.detail.trim()) {
        children.push(
          new Paragraph({
            spacing: { after: 80, line: 280 },
            indent: { left: 360 },
            children: [
              new TextRun({
                text: item.detail.trim(),
                font: FONT_NAME,
                size: 20,
                color: INK_SECONDARY,
              }),
            ],
          })
        );
      }
    }
  }

  // 8. Questions for the client
  children.push(sectionHeading(8, 'Questions for the client'));
  if (draft.questionsForClient.length === 0) {
    children.push(...bodyParagraphs('', unresolvedLabel, true));
  } else {
    draft.questionsForClient.forEach((q, idx) => {
      children.push(
        new Paragraph({
          spacing: { before: 80, after: 90, line: 280 },
          children: [
            new TextRun({
              text: `${idx + 1}. ${q.title.trim()}: `,
              font: FONT_NAME,
              size: 20,
              bold: true,
              color: INK_PRIMARY,
            }),
            new TextRun({
              text: q.question.trim(),
              font: FONT_NAME,
              size: 20,
              color: INK_SECONDARY,
            }),
          ],
        })
      );
    });
  }

  // 9. Definition of done (ONLY included if supplied!)
  if (draft.definitionOfDone.trim().length > 0) {
    children.push(
      sectionHeading(9, 'Definition of done'),
      ...bodyParagraphs(draft.definitionOfDone, unresolvedLabel)
    );
  }

  const doc = new Document({
    title: `${draft.projectTitle} — Requirements Specification`,
    creator: companyName,
    description: 'Project requirements specification generated by BriefReady',
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 1134, // ~20mm
              bottom: 1134,
              left: 1134,
              right: 1134,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${draft.projectTitle.trim() || 'Requirements Specification'}  ·  ${companyName}`,
                    font: FONT_NAME,
                    size: 16,
                    color: INK_MUTED,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${footerText}    |    Page `,
                    font: FONT_NAME,
                    size: 16,
                    color: INK_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: FONT_NAME,
                    size: 16,
                    color: INK_MUTED,
                  }),
                  new TextRun({
                    text: ' of ',
                    font: FONT_NAME,
                    size: 16,
                    color: INK_MUTED,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: FONT_NAME,
                    size: 16,
                    color: INK_MUTED,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function getDocxFileName(draft: GeneratedDocumentDraft): string {
  const safeFileSlug =
    (draft.projectTitle || 'project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'project';
  return `${safeFileSlug}-requirements.docx`;
}

export async function exportDocumentToDocx(
  draft: GeneratedDocumentDraft,
  settings: Partial<WorkspaceSettings> = {}
): Promise<void> {
  const blob = await buildDocxBlob(draft, settings);
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = getDocxFileName(draft);
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
