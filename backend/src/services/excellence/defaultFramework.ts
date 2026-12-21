// The initial ZeroPlastic Project Excellence Rating System framework (version 1), as specified
// by the product owner on 21 Dec 2026. The super admin can change any of it later on the
// Evaluation settings page: that creates a new framework version, and evaluations keep the
// version they were scored with.

export interface RubricLevels {
  1: string;
  3: string;
  5: string;
  7: string;
  9: string;
  10: string;
}

export interface CriterionConfig {
  key: string;
  name: string;
  maxMarks: number;
  description: string;
  /** What the evaluator looks at. */
  evaluate: string[];
  rubric: RubricLevels;
  /** Report sections that hold the answers and evidence for this criterion. */
  sections: string[];
}

export interface PillarConfig {
  key: string;
  name: string;
  criteria: CriterionConfig[];
}

export interface ClassificationConfig {
  key: string;
  name: string;
  label: string;
  /** Lowest official score (two decimals) in this band. Bands run down from 100 to 0. */
  min: number;
}

export interface CategoryConfig {
  key: string;
  name: string;
  subcategories: string[];
  /** Suggested impact indicators (keys from `indicators`). */
  indicators: string[];
}

export interface IndicatorConfig {
  key: string;
  name: string;
  unit: string;
  category: string;
  level: 'ACTIVITY' | 'OUTPUT' | 'OUTCOME' | 'IMPACT';
  direction: 'INCREASE' | 'DECREASE' | 'QUALITATIVE';
}

export interface FrameworkConfig {
  pillars: PillarConfig[];
  classifications: ClassificationConfig[];
  /** The universal 1 to 10 scale. */
  scale: Record<string, { name: string; description: string }>;
  minEvaluators: number;
  /** Highest minus lowest rating at or above this flags a criterion for moderation. */
  moderationThreshold: number;
  /** Ratings at or above `high`, or at or below `low`, need a written justification. */
  justification: { high: number; low: number };
  deadlines: { evaluationDays: number; clarificationDays: number; reminderDaysBefore: number };
  followUpDays: number[];
  notifications: { email: boolean };
  visibility: { clubSeesNationalAverage: boolean; publicLeaderboard: boolean; minProjectsForRanking: number };
  categories: CategoryConfig[];
  indicators: IndicatorConfig[];
  /** Evidence categories required at submission, per category key ("*" = every project). */
  evidenceRequirements: Record<string, string[]>;
  discussionQuestions: string[];
}

const c = (
  key: string,
  name: string,
  maxMarks: number,
  sections: string[],
  description: string,
  evaluate: string[],
  rubric: RubricLevels,
): CriterionConfig => ({ key, name, maxMarks, sections, description, evaluate, rubric });

export const DEFAULT_FRAMEWORK: FrameworkConfig = {
  pillars: [
    {
      key: 'A',
      name: 'Strategic Value and Impact',
      criteria: [
        c('C01', 'Relevance to ZeroPlastic’s Mission', 5, ['B', 'F'], 'How closely the project serves ZeroPlastic’s vision and mission.', [
          'Alignment with ZeroPlastic’s vision and mission',
          'Contribution to reducing plastic pollution',
          'Environmental conservation',
          'Behavioural change',
          'Relevance of the problem addressed',
          'Alignment between objectives and actual activities',
        ], {
          1: 'No clear link to plastic pollution, conservation or behaviour change; activities don’t match any stated objective.',
          3: 'Weak or indirect link to the mission; the problem is vague and activities drift from the objectives.',
          5: 'Clearly environmental and loosely tied to the mission; objectives and activities mostly match.',
          7: 'Directly addresses plastic pollution or conservation with a well-defined problem; activities follow the objectives.',
          9: 'Squarely on-mission with a sharp, evidenced problem and a deliberate behaviour-change design throughout.',
          10: 'A model expression of the mission that other clubs could adopt as the standard approach to this problem.',
        }),
        c('C02', 'Actual Environmental or Social Impact', 15, ['F', 'O'], 'Real, credible outcomes. This criterion carries the most weight.', [
          'Measurable environmental outcomes',
          'Measurable social outcomes',
          'Achievement of meaningful objectives',
          'Credibility of evidence',
          'Depth and significance of change',
          'Quality of measurement',
          'Verified results',
          'Positive and negative unintended outcomes',
        ], {
          1: 'No meaningful impact demonstrated after verification.',
          3: 'Limited outputs with weak evidence of change.',
          5: 'Basic measurable outputs with some credible results.',
          7: 'Meaningful outcomes with credible supporting evidence.',
          9: 'Exceptional verified outcomes exceeding ambitious expectations.',
          10: 'Demonstrably exceptional impact that establishes a national benchmark for comparable opportunities.',
        }),
        c('C03', 'Project Scale and Reach', 5, ['E', 'G'], 'Absolute reach and how ambitious it was for this club’s resources and opportunities.', [
          'Geographical coverage',
          'Direct and indirect beneficiaries',
          'Institutional reach',
          'Environmental scope',
          'Target audience coverage',
          'Ambition relative to available resources and opportunities',
          'Reach into new communities',
        ], {
          1: 'Reached almost none of the intended audience or area.',
          3: 'Reached a small part of the intended audience with little ambition for the club’s capacity.',
          5: 'Reached most of the intended audience at a scale typical for a club of this size.',
          7: 'Reached the full intended audience and stretched beyond the club’s usual scale.',
          9: 'Far exceeded intended reach or opened new communities, highly ambitious for the club’s resources.',
          10: 'Exceptional reach for the opportunity, a national reference for what a club of this size can achieve.',
        }),
        c('C04', 'Sustainability and Long-Term Value', 10, ['H'], 'What continues after the project ends, planned and verified.', [
          'Continuing benefits',
          'Permanent systems',
          'Behavioural change',
          'Maintenance arrangements',
          'Follow-up commitments',
          'Replicability',
          'Long-term ownership',
          'Verified continuation where available',
        ], {
          1: 'A one-off with nothing expected to remain and no follow-up.',
          3: 'Vague hopes of continuation with no owner, plan or follow-up commitments.',
          5: 'Some continuing benefit with basic follow-up commitments and a named owner.',
          7: 'Clear continuing benefits, realistic maintenance and follow-ups; replicable by other clubs.',
          9: 'A lasting system or institutional change in place, with follow-ups already verified.',
          10: 'Verified long-term change and ownership that other clubs are replicating or could replicate as a model.',
        }),
      ],
    },
    {
      key: 'B',
      name: 'Project Management and Execution',
      criteria: [
        c('C05', 'Planning and Preparedness', 5, ['B', 'C'], 'Quality of objectives, targets, timeline, logistics and risk planning.', [
          'Clear objectives',
          'Realistic targets',
          'Timeline',
          'Logistics',
          'Resource planning',
          'Task allocation',
          'Permissions',
          'Risk management',
          'Contingency planning',
        ], {
          1: 'No real plan: objectives, timeline and permissions were missing.',
          3: 'A rough plan with unclear objectives and gaps in permissions or logistics.',
          5: 'A workable plan with objectives, timeline and basic logistics; risks barely considered.',
          7: 'A thorough plan with realistic targets, permissions, task allocation and identified risks.',
          9: 'Excellent planning with measurable targets, risk and contingency plans that were actually used.',
          10: 'A planning pack other clubs could use as a template.',
        }),
        c('C06', 'Leadership and Ownership', 5, ['D'], 'Initiative, accountability and decision-making by the project’s leaders.', [
          'Initiative',
          'Accountability',
          'Decision-making',
          'Delegation',
          'Problem-solving',
          'Adaptability',
          'Motivation of team members',
          'Responsibility for outcomes',
        ], {
          1: 'No visible leadership; nobody took responsibility for outcomes.',
          3: 'Leadership was reactive with poor delegation and problems left unresolved.',
          5: 'Leaders ran the project adequately and dealt with the main issues.',
          7: 'Clear ownership, sound decisions and good delegation; challenges handled well.',
          9: 'Outstanding initiative and accountability that turned setbacks into strengths.',
          10: 'Exemplary leadership that set a standard for the movement.',
        }),
        c('C07', 'Teamwork and Coordination', 5, ['D'], 'How the organising committee worked together.', [
          'Internal communication',
          'Cooperation',
          'Fair distribution of responsibilities',
          'Contribution across the team',
          'Coordination between committees',
          'Conflict resolution',
          'Mutual support',
        ], {
          1: 'One or two people did everything; the team didn’t function.',
          3: 'Uneven contributions and poor coordination caused visible problems.',
          5: 'Responsibilities were shared and the team coordinated adequately.',
          7: 'Well-distributed work, good communication and conflicts resolved constructively.',
          9: 'Highly coordinated committees with strong, evidenced contribution from the whole team.',
          10: 'A model of teamwork that other clubs could learn from.',
        }),
        c('C08', 'Quality of Execution', 10, ['N'], 'How well the project was actually delivered.', [
          'Professionalism',
          'Punctuality',
          'Operational effectiveness',
          'Attention to detail',
          'Safety',
          'Participant experience',
          'Completion of planned activities',
          'Handling of unexpected situations',
          'Overall delivery quality',
        ], {
          1: 'Most planned activities didn’t happen or there were serious safety problems.',
          3: 'Delivery was disorganised, late or unsafe in places, and participants were affected.',
          5: 'Planned activities were delivered with some organisational issues.',
          7: 'Delivered on time, safely and professionally, with a good participant experience.',
          9: 'Polished, safe and punctual delivery with unexpected situations handled smoothly.',
          10: 'Flawless delivery that sets the national standard for this kind of project.',
        }),
      ],
    },
    {
      key: 'C',
      name: 'Volunteer and Stakeholder Engagement',
      criteria: [
        c('C09', 'Volunteer Participation and Engagement', 10, ['E'], 'Active, meaningful Volunteer contribution relative to club capacity.', [
          'Active volunteer contribution',
          'Participation relative to club capacity',
          'Meaningful responsibilities',
          'Volunteer hours',
          'Motivation',
          'Inclusivity',
          'Training',
          'Volunteer learning and development',
          'Feedback and satisfaction',
        ], {
          1: 'Few Volunteers took part and they had no meaningful role.',
          3: 'Low participation for the club’s size; Volunteers were mostly passive.',
          5: 'Reasonable participation with some Volunteers given real responsibilities.',
          7: 'Strong participation for the club’s capacity, with briefing, real roles and feedback collected.',
          9: 'Exceptional engagement: most Volunteers active, trained, and reporting real learning.',
          10: 'A benchmark for Volunteer engagement across the movement.',
        }),
        c('C10', 'Partnerships and Stakeholder Engagement', 5, ['J'], 'Relevance and quality of partners and stakeholders.', [
          'Relevance of partnerships',
          'Quality of stakeholder involvement',
          'Community participation',
          'Institutional support',
          'Contributions received',
          'Continued collaboration opportunities',
        ], {
          1: 'No relevant stakeholders were involved where they were clearly needed.',
          3: 'Stakeholders were named but contributed little.',
          5: 'Relevant stakeholders took part and made some contribution.',
          7: 'Well-chosen partners made real contributions and relationships continue.',
          9: 'Strong, multi-sector partnerships that materially improved outcomes.',
          10: 'A partnership model that sets a national example.',
        }),
      ],
    },
    {
      key: 'D',
      name: 'Finance and Accountability',
      criteria: [
        c('C11', 'Financial and Resource Efficiency', 5, ['I'], 'Value for money and resourcefulness. Zero-budget projects can earn 10/10.', [
          'Budget management',
          'Value for money',
          'Effective use of resources',
          'Cost-effectiveness',
          'Responsible procurement',
          'Sponsorship utilization',
          'Waste minimization',
          'Resourcefulness',
        ], {
          1: 'Funds or resources were wasted or unaccounted for.',
          3: 'Poor value for money or large unexplained deviations from budget.',
          5: 'Budget was managed adequately with reasonable value for money.',
          7: 'Good value for money, sensible procurement and deviations explained.',
          9: 'Highly resourceful: strong outcomes for the resources used, minimal waste.',
          10: 'Exceptional value for money (including zero-budget delivery) that is a model for others.',
        }),
        c('C12', 'Transparency, Reporting and Documentation', 5, ['I', 'O'], 'Completeness, accuracy, timeliness and honesty of the report.', [
          'Completeness of reports',
          'Accuracy',
          'Timely submission',
          'Financial transparency',
          'Availability of supporting documents',
          'Credibility of attendance records',
          'Credibility of impact measurements',
          'Honesty regarding limitations',
        ], {
          1: 'Report missing or unreliable; key claims unsupported.',
          3: 'Late or incomplete report with weak evidence for key figures.',
          5: 'Complete report with basic evidence; some figures hard to verify.',
          7: 'Timely, complete report with good evidence and transparent finances.',
          9: 'Exemplary documentation; every key claim verifiable and limitations openly stated.',
          10: 'A reporting standard other clubs should copy.',
        }),
      ],
    },
    {
      key: 'E',
      name: 'Creativity, Branding and Public Relations',
      criteria: [
        c('C13', 'Creativity, Innovation and Aesthetic Quality', 5, ['K'], 'Originality and environmentally responsible presentation. Expensive decoration earns nothing.', [
          'Originality',
          'Creative concept',
          'Innovative solutions',
          'Overall beauty and visual appeal',
          'Event atmosphere',
          'Venue presentation',
          'Branding consistency',
          'Participant experience',
          'Environmentally responsible design',
          'Quality of creative materials',
        ], {
          1: 'No creative concept; presentation was careless or used wasteful materials.',
          3: 'Routine format with weak presentation or inconsistent branding.',
          5: 'A familiar format presented neatly with acceptable branding.',
          7: 'A clear creative concept, attractive and responsible presentation, consistent branding.',
          9: 'Highly original and beautiful while low-impact; participants clearly engaged by the design.',
          10: 'A landmark creative concept that defines how such projects can look and feel.',
        }),
        c('C14', 'Media Presence and Public Relations', 5, ['L'], 'External publicity, judged on audience relevance and quality, not volume.', [
          'PR strategy',
          'External publicity',
          'Independent media coverage',
          'University recognition',
          'Partner recognition',
          'Communication effectiveness',
          'Audience relevance',
          'Quality of public messaging',
        ], {
          1: 'No external communication at all.',
          3: 'Minimal outreach with no strategy and no external coverage.',
          5: 'Some planned outreach and recognition from the university or partners.',
          7: 'A clear PR strategy with relevant external coverage and accurate messaging.',
          9: 'Independent media coverage in relevant outlets with strong, accurate messaging.',
          10: 'National-standard PR that measurably raised ZeroPlastic’s public profile.',
        }),
        c('C15', 'Social Media and Digital Communication', 5, ['M'], 'Meaningful engagement and storytelling before, during and after the project.', [
          'Pre-event promotion',
          'During-event communication',
          'Post-event communication',
          'Storytelling',
          'Photography and videography',
          'Educational content',
          'Engagement',
          'Digital reach relative to audience',
          'Visual quality',
          'Branding consistency',
          'Communication of project outcomes',
        ], {
          1: 'No digital communication.',
          3: 'A few posts with little engagement and no outcome reporting.',
          5: 'Posts before and after the event with modest engagement.',
          7: 'A planned campaign across stages with good visuals, education and outcome reporting.',
          9: 'Compelling storytelling with strong, meaningful engagement for the audience size.',
          10: 'A benchmark digital campaign other clubs could follow.',
        }),
      ],
    },
  ],
  classifications: [
    { key: 'DIAMOND', name: 'Diamond', label: 'National Benchmark', min: 95 },
    { key: 'PLATINUM', name: 'Platinum', label: 'Outstanding', min: 90 },
    { key: 'GOLD', name: 'Gold', label: 'Excellent', min: 80 },
    { key: 'SILVER', name: 'Silver', label: 'Very Good', min: 70 },
    { key: 'BRONZE', name: 'Bronze', label: 'Good', min: 60 },
    { key: 'STANDARD', name: 'Standard', label: 'Satisfactory', min: 50 },
    { key: 'IMPROVEMENT_REQUIRED', name: 'Improvement Required', label: 'Below Expectations', min: 40 },
    { key: 'UNSATISFACTORY', name: 'Unsatisfactory', label: 'Major Improvement Required', min: 0 },
  ],
  scale: {
    '10': { name: 'Exceptional', description: 'Sets a national benchmark and can serve as a model for other clubs.' },
    '9': { name: 'Outstanding', description: 'Significantly exceeds expectations with strong supporting evidence.' },
    '8': { name: 'Excellent', description: 'Exceeds expected standards with only minor limitations.' },
    '7': { name: 'Very Good', description: 'Fully meets expectations with several additional strengths.' },
    '6': { name: 'Good', description: 'Meets expected standards with some room for improvement. The normal expected standard.' },
    '5': { name: 'Satisfactory', description: 'Meets minimum acceptable requirements.' },
    '4': { name: 'Below Average', description: 'Partially meets requirements with noticeable weaknesses.' },
    '3': { name: 'Poor', description: 'Significant shortcomings affecting project performance.' },
    '2': { name: 'Very Poor', description: 'Minimal effort or achievement.' },
    '1': { name: 'Unsatisfactory', description: 'The requirement was largely unfulfilled or absent.' },
  },
  minEvaluators: 2,
  moderationThreshold: 3,
  justification: { high: 9, low: 3 },
  deadlines: { evaluationDays: 14, clarificationDays: 7, reminderDaysBefore: 3 },
  followUpDays: [30, 90, 180, 365],
  notifications: { email: true },
  visibility: { clubSeesNationalAverage: true, publicLeaderboard: false, minProjectsForRanking: 3 },
  categories: [
    { key: 'BEACH_CLEANUP', name: 'Beach cleanup', subcategories: ['Coastal', 'Lagoon', 'Riverbank'], indicators: ['PLASTIC_KG', 'MIXED_WASTE_KG', 'RECYCLED_KG', 'DIVERTED_KG', 'COASTLINE_KM', 'AREA_CLEANED'] },
    { key: 'COMMUNITY_CLEANUP', name: 'Community cleanup', subcategories: ['Village', 'Urban', 'Public space'], indicators: ['PLASTIC_KG', 'MIXED_WASTE_KG', 'RECYCLED_KG', 'DIVERTED_KG', 'AREA_CLEANED', 'HOUSEHOLDS'] },
    { key: 'AWARENESS', name: 'Environmental awareness campaign', subcategories: ['Public', 'Door to door', 'Online'], indicators: ['HOUSEHOLDS', 'PEOPLE_TRAINED', 'KNOWLEDGE_GAIN', 'BEHAVIOUR_CHANGE', 'COMMITMENTS'] },
    { key: 'FACULTY_AWARENESS', name: 'University faculty awareness programme', subcategories: [], indicators: ['STUDENTS_EDUCATED', 'KNOWLEDGE_GAIN', 'COMMITMENTS', 'INSTITUTIONS_ADOPTING'] },
    { key: 'SCHOOL_AWARENESS', name: 'School awareness programme', subcategories: [], indicators: ['STUDENTS_EDUCATED', 'SCHOOLS_REACHED', 'KNOWLEDGE_GAIN', 'COMMITMENTS'] },
    { key: 'PEN_COLLECTION', name: 'Pen collection campaign', subcategories: [], indicators: ['PENS_COLLECTED', 'PENS_RECYCLED', 'COLLECTION_POINTS', 'INSTITUTIONS_ADOPTING'] },
    { key: 'PLASTIC_RECYCLING', name: 'Plastic collection and recycling initiative', subcategories: [], indicators: ['PLASTIC_KG', 'RECYCLED_KG', 'DIVERTED_KG', 'COLLECTION_POINTS', 'ITEMS_AVOIDED'] },
    { key: 'TREE_PLANTING', name: 'Tree planting programme', subcategories: ['Mangrove', 'Native forest', 'Urban'], indicators: ['TREES_PLANTED', 'TREES_SURVIVING', 'TREE_SURVIVAL_PCT', 'AREA_RESTORED'] },
    { key: 'CONSERVATION', name: 'Environmental conservation project', subcategories: [], indicators: ['AREA_RESTORED', 'AREA_CLEANED', 'COMMUNITIES_REACHED'] },
    { key: 'PLASTIC_FREE_EVENT', name: 'Plastic-free event', subcategories: [], indicators: ['ITEMS_AVOIDED', 'REUSABLES_DISTRIBUTED', 'PLASTIC_KG'] },
    { key: 'RESEARCH', name: 'Research project', subcategories: [], indicators: ['POLICIES_CHANGED', 'INSTITUTIONS_ADOPTING'] },
    { key: 'WORKSHOP', name: 'Workshop or training programme', subcategories: [], indicators: ['PEOPLE_TRAINED', 'KNOWLEDGE_GAIN', 'COMMITMENTS'] },
    { key: 'COMMUNITY_ENGAGEMENT', name: 'Community engagement project', subcategories: [], indicators: ['HOUSEHOLDS', 'COMMUNITIES_REACHED', 'BEHAVIOUR_CHANGE'] },
    { key: 'ADVOCACY', name: 'Advocacy campaign', subcategories: [], indicators: ['POLICIES_CHANGED', 'COMMITMENTS', 'INSTITUTIONS_ADOPTING'] },
    { key: 'CREATIVE', name: 'Creative environmental initiative', subcategories: [], indicators: ['ITEMS_AVOIDED', 'REUSABLES_DISTRIBUTED', 'KNOWLEDGE_GAIN'] },
    { key: 'OTHER', name: 'Other environmental or social impact project', subcategories: [], indicators: [] },
  ],
  indicators: [
    { key: 'PLASTIC_KG', name: 'Plastic collected', unit: 'kg', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'MIXED_WASTE_KG', name: 'Mixed waste collected', unit: 'kg', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'RECYCLED_KG', name: 'Waste recycled', unit: 'kg', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'DIVERTED_KG', name: 'Waste diverted from landfill', unit: 'kg', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'PENS_COLLECTED', name: 'Pens collected', unit: 'pens', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'PENS_RECYCLED', name: 'Pens recycled', unit: 'pens', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'ITEMS_AVOIDED', name: 'Single-use plastic items avoided', unit: 'items', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'REUSABLES_DISTRIBUTED', name: 'Reusable alternatives distributed', unit: 'items', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'TREES_PLANTED', name: 'Trees planted', unit: 'trees', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'TREES_SURVIVING', name: 'Surviving trees', unit: 'trees', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'TREE_SURVIVAL_PCT', name: 'Tree survival', unit: '%', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'AREA_CLEANED', name: 'Area cleaned', unit: 'm²', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'AREA_RESTORED', name: 'Area restored', unit: 'm²', category: 'ENVIRONMENTAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'COASTLINE_KM', name: 'Coastline cleaned', unit: 'km', category: 'ENVIRONMENTAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'HOUSEHOLDS', name: 'Households reached', unit: 'households', category: 'SOCIAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'STUDENTS_EDUCATED', name: 'Students educated', unit: 'students', category: 'EDUCATIONAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'SCHOOLS_REACHED', name: 'Schools reached', unit: 'schools', category: 'EDUCATIONAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'COMMUNITIES_REACHED', name: 'Communities reached', unit: 'communities', category: 'SOCIAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'PEOPLE_TRAINED', name: 'Individuals trained', unit: 'people', category: 'EDUCATIONAL', level: 'OUTPUT', direction: 'INCREASE' },
    { key: 'INSTITUTIONS_ADOPTING', name: 'Institutions adopting new practices', unit: 'institutions', category: 'INSTITUTIONAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'COLLECTION_POINTS', name: 'Permanent collection points established', unit: 'points', category: 'INSTITUTIONAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'KNOWLEDGE_GAIN', name: 'Improvement in environmental knowledge', unit: '% points', category: 'BEHAVIOURAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'BEHAVIOUR_CHANGE', name: 'Changes in environmental behaviour', unit: '', category: 'BEHAVIOURAL', level: 'OUTCOME', direction: 'QUALITATIVE' },
    { key: 'COMMITMENTS', name: 'Environmental commitments obtained', unit: 'commitments', category: 'BEHAVIOURAL', level: 'OUTCOME', direction: 'INCREASE' },
    { key: 'POLICIES_CHANGED', name: 'Policies or practices changed', unit: 'policies', category: 'INSTITUTIONAL', level: 'IMPACT', direction: 'INCREASE' },
  ],
  evidenceRequirements: {
    '*': ['PHOTOGRAPHS', 'ATTENDANCE_RECORDS'],
    BEACH_CLEANUP: ['WASTE_HANDOVER'],
    PLASTIC_RECYCLING: ['RECYCLING_CERTIFICATES'],
    PEN_COLLECTION: ['RECYCLING_CERTIFICATES'],
  },
  discussionQuestions: [
    'What problem were you trying to solve?',
    'What did you originally plan to achieve, and what did you actually achieve?',
    'What evidence demonstrates the impact of your project?',
    'What was your biggest challenge, and how did your team overcome it?',
    'How were volunteers involved in meaningful ways?',
    'What will remain or continue six months after this project?',
    'If you conducted this project again, what would you improve?',
  ],
};

/** Evidence categories (section O). */
export const EVIDENCE_CATEGORIES: Record<string, { name: string; restricted?: boolean }> = {
  FINAL_REPORT: { name: 'Final project report' },
  PROPOSAL: { name: 'Project proposal' },
  TIMELINE: { name: 'Timeline or action plan' },
  APPROVAL_LETTERS: { name: 'Approval or permission letters' },
  RISK_ASSESSMENT: { name: 'Risk assessment' },
  COMMITTEE_STRUCTURE: { name: 'Organising committee structure' },
  PHOTOGRAPHS: { name: 'Photographs' },
  BEFORE_AFTER: { name: 'Before and after evidence' },
  ATTENDANCE_RECORDS: { name: 'Attendance records', restricted: true },
  VOLUNTEER_RECORDS: { name: 'Volunteer contribution records', restricted: true },
  FINANCIAL_STATEMENTS: { name: 'Financial statements', restricted: true },
  RECEIPTS: { name: 'Receipts and invoices', restricted: true },
  SPONSORSHIP: { name: 'Sponsorship documents', restricted: true },
  MEDIA_COVERAGE: { name: 'Media coverage' },
  SOCIAL_ANALYTICS: { name: 'Social media analytics' },
  IMPACT_EVIDENCE: { name: 'Impact measurement evidence' },
  RECYCLING_CERTIFICATES: { name: 'Recycling certificates' },
  WASTE_HANDOVER: { name: 'Waste handover documents' },
  FEEDBACK_FORMS: { name: 'Feedback forms', restricted: true },
  PARTNERSHIP_LETTERS: { name: 'Partnership letters' },
  FOLLOW_UP_PLANS: { name: 'Follow-up plans' },
  CREATIVE_MATERIALS: { name: 'Branding and creative materials' },
  VIDEOS: { name: 'Highlight videos' },
  OTHER: { name: 'Other supporting documents' },
};

export const STAKEHOLDER_CATEGORIES = [
  'University authorities',
  'Faculties and departments',
  'Government institutions',
  'Local authorities',
  'Corporate organizations',
  'NGOs',
  'Community organizations',
  'Schools',
  'Environmental experts',
  'Media organizations',
  'Other university clubs',
  'Other partners',
];

export const MEDIA_TYPES = ['Television', 'Radio', 'Newspaper', 'Online news', 'University media', 'Partner organization media', 'Blogs', 'Podcasts', 'Other external coverage'];
export const SOCIAL_PLATFORMS = ['Facebook', 'Instagram', 'TikTok', 'LinkedIn', 'YouTube', 'X', 'Website', 'Other'];
