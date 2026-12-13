import {
  FIXED_WORKSPACE_NAME,
  type ProjectBundle,
  type Requirement,
  type Section,
  type Source,
  type WorkspaceMode,
} from './types';
import { generateSafeId } from './validation';

/**
 * Creates the full Meridian Online Store sample project with 3 text sources
 * (WhatsApp thread, PDF text, voice transcript), 4 sections, 10 Stitch-faithful
 * requirements, and an editable paper document so every screen can be tested
 * without Gemini calls.
 */
export function createMeridianSampleBundle(
  workspaceMode: WorkspaceMode = 'company',
  options?: { workspaceName?: string; ownerAssigneeId?: string }
): ProjectBundle {
  const now = new Date().toISOString();
  const projectId = generateSafeId('proj_meridian');
  const workspaceName = options?.workspaceName?.trim().slice(0, 80) || FIXED_WORKSPACE_NAME;
  const ownerAssigneeId = options?.ownerAssigneeId || 'mem_elena';

  const srcWhatsappId = generateSafeId('src_wa');
  const srcPdfId = generateSafeId('src_pdf');
  const srcVoiceId = generateSafeId('src_voice');

  const secDesignerId = generateSafeId('sec_designer');
  const secFrontendId = generateSafeId('sec_frontend');
  const secBackendId = generateSafeId('sec_backend');
  const secOtherId = generateSafeId('sec_other');

  const sources: Source[] = [
    {
      id: srcWhatsappId,
      projectId,
      type: 'text',
      name: 'WhatsApp thread — Sarah (Client)',
      status: 'ready',
      text: `[10:12] Sarah (Meridian Home): Morning Elena! Quick notes from our store manager before we kick off the redesign.
[10:14] Sarah (Meridian Home): First thing — customers really need a clean product catalog with categories so they can browse lighting, seating, and textiles without digging through everything.
[10:16] Sarah (Meridian Home): Also we already have all our items in a SKU spreadsheet from the warehouse, so we want product data imported from our SKU spreadsheet rather than typing 300 products manually.
[10:18] Sarah (Meridian Home): Let me know what else you need from us!`,
      meta: {
        channel: 'WhatsApp',
        sourceLabel: 'WhatsApp',
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: srcPdfId,
      projectId,
      type: 'file',
      name: 'Meridian_Store_Brief.pdf',
      status: 'ready',
      text: `MERIDIAN HOME GOODS — ONLINE STORE BRIEF (Page 1)

1. Brand Direction
We are moving our flagship catalog online. We want a modern, simple interface that feels calm and lets the furniture and materials breathe.

2. Product Pages
Every item page must display clear product detail information: dimensions, care instructions, and showroom availability so visitors know whether they can inspect a piece in our Portland showroom.

3. Timing
Our autumn collection arrives soon, so we need the store ready as soon as possible. Exact launch date is still open pending studio capacity.`,
      meta: {
        fileName: 'Meridian_Store_Brief.pdf',
        fileSize: '420 KB',
        pages: '1 page',
        sourceLabel: 'PDF',
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: srcVoiceId,
      projectId,
      type: 'transcript',
      name: 'Kickoff Voice Note — Sarah',
      status: 'ready',
      text: `0:00 — Sarah: Hey Elena, just following up after sending the PDF. On the homepage header, let's keep navigation with three main categories up front — Lighting, Seating, and Textiles — so people don't get overwhelmed.
0:14 — Sarah: Oh, and we obviously need online payment at checkout, though we haven't decided between Stripe or Shopify Payments yet. Also maybe customer accounts and login so returning buyers can check past orders, or maybe guest checkout is enough for now — not totally sure.`,
      meta: {
        duration: '0:42',
        sourceLabel: 'Voice note',
      },
      createdAt: now,
      updatedAt: now,
    },
  ];

  const sections: Section[] = [
    {
      id: secDesignerId,
      projectId,
      name: 'Designer',
      order: 0,
      assigneeId: workspaceMode === 'company' ? 'mem_priya' : null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: secFrontendId,
      projectId,
      name: 'Frontend',
      order: 1,
      assigneeId: workspaceMode === 'company' ? 'mem_daniel' : null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: secBackendId,
      projectId,
      name: 'Backend',
      order: 2,
      assigneeId: workspaceMode === 'company' ? 'mem_samira' : null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: secOtherId,
      projectId,
      name: 'Other',
      order: 3,
      assigneeId: workspaceMode === 'company' ? ownerAssigneeId : null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const requirements: Requirement[] = [
    // --- CONFIRMED (3) ---
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Product catalog with categories',
      description:
        'Organize the storefront catalog into browsable categories (lighting, seating, textiles) so shoppers can filter products directly.',
      category: 'confirmed',
      sourceId: srcWhatsappId,
      location: 'WhatsApp · 10:14',
      quote: 'customers really need a clean product catalog with categories so they can browse lighting, seating, and textiles',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      sectionId: secFrontendId,
      assigneeId: workspaceMode === 'company' ? 'mem_daniel' : null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Product detail information: dimensions, care instructions, showroom availability',
      description:
        'Each product detail page must display structured dimensions, care instructions, and current Portland showroom availability.',
      category: 'confirmed',
      sourceId: srcPdfId,
      location: 'PDF · p.1',
      quote: 'Every item page must display clear product detail information: dimensions, care instructions, and showroom availability',
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      sectionId: secDesignerId,
      assigneeId: workspaceMode === 'company' ? 'mem_priya' : null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Navigation with three main categories up front',
      description:
        'Top-level header navigation highlights three primary categories: Lighting, Seating, and Textiles.',
      category: 'confirmed',
      sourceId: srcVoiceId,
      location: 'Voice note · 0:00',
      quote: "let's keep navigation with three main categories up front — Lighting, Seating, and Textiles",
      quoteVerified: true,
      decisionNeeded: null,
      questionForClient: null,
      sectionId: secFrontendId,
      assigneeId: workspaceMode === 'company' ? 'mem_daniel' : null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },

    // --- UNCLEAR (5) ---
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Modern, simple interface',
      description:
        'Client requested a calm, modern look without specifying visual references, typography, or layout density.',
      category: 'unclear',
      sourceId: srcPdfId,
      location: 'PDF · p.1',
      quote: 'We want a modern, simple interface that feels calm and lets the furniture and materials breathe.',
      quoteVerified: true,
      decisionNeeded:
        'Gemini suggestion: Request 2–3 reference stores and confirm whether brand fonts/colors already exist.',
      questionForClient:
        'Could you share 2–3 online stores whose visual style matches what you envision for Meridian?',
      sectionId: secDesignerId,
      assigneeId: workspaceMode === 'company' ? 'mem_priya' : null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Ready as soon as possible',
      description:
        'Client tied launch loosely to the autumn collection without defining a concrete target launch date or phased milestone.',
      category: 'unclear',
      sourceId: srcPdfId,
      location: 'PDF · p.1',
      quote: 'Our autumn collection arrives soon, so we need the store ready as soon as possible.',
      quoteVerified: true,
      decisionNeeded:
        'Gemini suggestion: Establish a concrete launch window and confirm whether a soft launch is acceptable.',
      questionForClient:
        'What is the exact date your autumn collection arrives, and do you have a hard launch deadline?',
      sectionId: secOtherId,
      assigneeId: workspaceMode === 'company' ? ownerAssigneeId : null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Online payment',
      description:
        'Checkout must support online payments, but the payment gateway (Stripe vs. Shopify Payments) and supported methods are undecided.',
      category: 'unclear',
      sourceId: srcVoiceId,
      location: 'Voice note · 0:14',
      quote: "we obviously need online payment at checkout, though we haven't decided between Stripe or Shopify Payments yet.",
      quoteVerified: true,
      decisionNeeded:
        'Gemini suggestion: Confirm payment processor, supported currencies, and tax calculation requirements before backend setup.',
      questionForClient:
        'Will you process payments via Stripe or Shopify Payments, and do you need Apple Pay or Buy Now Pay Later?',
      sectionId: secBackendId,
      assigneeId: workspaceMode === 'company' ? 'mem_samira' : null,
      origin: 'ai',
      reviewed: true,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Customer accounts and login',
      description:
        'Client is uncertain whether buyers need persistent accounts with order history or if guest checkout alone is sufficient.',
      category: 'unclear',
      sourceId: srcVoiceId,
      location: 'Voice note · 0:14',
      quote: 'Also maybe customer accounts and login so returning buyers can check past orders, or maybe guest checkout is enough for now',
      quoteVerified: true,
      decisionNeeded:
        'Gemini suggestion: Decide whether guest checkout alone is sufficient or if customer accounts are required.',
      questionForClient:
        'Do you want full customer accounts and order history now, or should we launch with guest checkout only?',
      sectionId: null, // Uncertain responsibility stays in Unassigned
      assigneeId: null,
      origin: 'ai',
      reviewed: false,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Product data from SKU spreadsheet',
      description:
        'Client plans to import ~300 products from a warehouse SKU spreadsheet, but format, ongoing sync vs. one-time import, and schema are unknown.',
      category: 'unclear',
      sourceId: srcWhatsappId,
      location: 'WhatsApp · 10:16',
      quote: 'we want product data imported from our SKU spreadsheet rather than typing 300 products manually.',
      quoteVerified: true,
      decisionNeeded:
        'Gemini suggestion: Inspect a sample CSV/XLSX export and clarify whether inventory updates stay manual or synced.',
      questionForClient:
        'Can you share a sample of the SKU spreadsheet, and is this a one-time import or an ongoing inventory sync?',
      sectionId: null, // Uncertain responsibility stays in Unassigned
      assigneeId: null,
      origin: 'ai',
      reviewed: false,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },

    // --- MISSING (2 — no quote, no sourceId) ---
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Who provides product photos and content',
      description:
        'Sources do not state who owns photography, product copywriting, and care-instruction text for the ~300 catalog items.',
      category: 'missing',
      sourceId: null,
      location: null,
      quote: null,
      quoteVerified: false,
      decisionNeeded:
        'Gemini suggestion: Assign content ownership and photography delivery deadlines before design handoff.',
      questionForClient:
        'Will Meridian supply final product photography and care copy for all items, and when will assets be ready?',
      sectionId: null,
      assigneeId: null,
      origin: 'ai',
      reviewed: false,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: generateSafeId('req'),
      projectId,
      title: 'Shipping and delivery options',
      description:
        'No mention of shipping regions, flat vs. carrier-calculated rates, oversized furniture freight, or Portland showroom pickup.',
      category: 'missing',
      sourceId: null,
      location: null,
      quote: null,
      quoteVerified: false,
      decisionNeeded:
        'Gemini suggestion: Define shipping zones, large-item freight rules, and local showroom pickup options.',
      questionForClient:
        'Which regions will you ship to, how should oversized furniture delivery be priced, and will you offer showroom pickup?',
      sectionId: null,
      assigneeId: null,
      origin: 'ai',
      reviewed: false,
      completed: false,
      clientConfirmed: 'not_sent',
      createdAt: now,
      updatedAt: now,
    },
  ];

  const document = {
    id: 'main',
    projectId,
    overview:
      'Meridian Home Goods is launching a catalog-first online store for its lighting, seating, and textiles collection. This brief consolidates requirements extracted from client WhatsApp messages, the written store brief PDF, and the kickoff voice note for human review prior to client confirmation.',
    scope:
      'Requirements confirmed so far cover a categorized product catalog (lighting, seating, textiles), structured product detail pages showing dimensions, care instructions, and Portland showroom availability, and primary storefront navigation featuring three main categories up front. Unclear and missing areas remain to be confirmed with the client.',
    timeline: 'To be confirmed',
    budget: 'Sarah (Client)',
    customNotes: '',
    createdAt: now,
    updatedAt: now,
  };

  return {
    project: {
      id: projectId,
      workspaceName,
      workspaceMode,
      name: 'Meridian Online Store',
      clientName: 'Meridian Home Goods',
      description: 'Online storefront for lighting, seating, and textiles with showroom availability.',
      status: 'active',
      sourceCount: sources.length,
      confirmedCount: requirements.filter((r) => r.category === 'confirmed').length,
      unclearCount: requirements.filter((r) => r.category === 'unclear').length,
      missingCount: requirements.filter((r) => r.category === 'missing').length,
      createdAt: now,
      updatedAt: now,
    },
    sources,
    sections,
    requirements,
    document,
  };
}
