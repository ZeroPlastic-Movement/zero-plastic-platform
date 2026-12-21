// Question catalogue for the Excellence report (sections A to O). The portal draws the form
// from this list (GET /portal/excellence/catalogue), and the API uses it to check what can be
// saved and what must be answered before submission. Structured inputs (tables and numbers)
// are described in `NUMBER_FIELDS` and handled by their own code.
//
// stage: 'proposal' questions are asked when the project is planned and kept with the
// approved proposal; 'report' questions are asked after the project.

export interface Question {
  key: string;
  label: string;
  hint?: string;
  type: 'short' | 'long' | 'yesno' | 'choice';
  options?: string[];
  required?: boolean;
  stage: 'proposal' | 'report';
  /** Only asked when another answer has this value. */
  showIf?: { key: string; in: string[] };
}

export interface SectionDef {
  key: string;
  title: string;
  intro: string;
  /** Can the whole section be marked Not applicable (with a reason)? */
  canSkip?: boolean;
  questions: Question[];
}

const q = (key: string, label: string, extra: Partial<Question> = {}): Question => ({ key, label, type: 'long', stage: 'report', ...extra });
const p = (key: string, label: string, extra: Partial<Question> = {}): Question => q(key, label, { stage: 'proposal', ...extra });

export const SECTIONS: SectionDef[] = [
  {
    key: 'A',
    title: 'Basic project information',
    intro: 'Most of this comes from the project you already created. Add the category, reach and people involved.',
    questions: [
      q('A_DELIVERY', 'Project delivery format', { type: 'choice', options: ['Physical', 'Online', 'Hybrid'], required: true }),
      q('A_LOCATIONS', 'Other locations', { type: 'short', hint: 'If the project ran in more than one place, list them, separated by commas.' }),
      q('A_CHAIR', 'Project chairperson', { type: 'short', required: true }),
      q('A_COCHAIRS', 'Co-chairpersons', { type: 'short', hint: 'Names, separated by commas.' }),
      q('A_OFFICIALS', 'Supervising club officials', { type: 'short' }),
      q('A_PARTNERS', 'Other partner organisations', { type: 'short', hint: 'Partners already approved on the project are listed for you.' }),
    ],
  },
  {
    key: 'B',
    title: 'Purpose and strategic relevance',
    intro: 'Why the project was needed and what it set out to achieve. Objectives with targets are fixed once the project is approved.',
    questions: [
      p('B1', 'What environmental or social problem does this project address?', { required: true }),
      p('B2', 'Why was this project necessary?'),
      p('B3', 'How was the need for this project identified?', { hint: 'For example a site survey, a request from a school, or data from an earlier cleanup.' }),
      p('B4', 'How does this project contribute to the mission and vision of ZeroPlastic?', { required: true }),
      p('B5', 'Who are the intended beneficiaries?'),
      p('B6', 'What are the main objectives of this project?'),
      p('B7', 'What environmental or behavioural change is expected?'),
      p('B8', 'What would happen if this problem remained unaddressed?'),
    ],
  },
  {
    key: 'C',
    title: 'Planning and preparedness',
    intro: 'How the project was planned. Attach the proposal, timeline, permissions or risk assessment if you have them.',
    questions: [
      p('C1', 'Describe the project implementation plan.', { required: true }),
      p('C2', 'What were the major milestones and deadlines?'),
      p('C3', 'How were responsibilities distributed?'),
      p('C4', 'What resources were required?'),
      p('C5', 'What permissions and approvals were required?'),
      p('C6', 'What risks were identified?'),
      p('C7', 'What safety measures were planned?'),
      p('C8', 'What contingency plans were prepared?'),
      p('C9', 'How were logistics and transportation managed?'),
      p('C10', 'How was environmental responsibility built into the planning?'),
    ],
  },
  {
    key: 'D',
    title: 'Leadership and teamwork',
    intro: 'How the organising committee led and worked together. Add the team contribution table below.',
    questions: [
      q('D1', 'Who led the project and what were their responsibilities?', { required: true }),
      q('D2', 'How were decisions made?'),
      q('D3', 'How were tasks delegated among team members?'),
      q('D4', 'How did the organising committee coordinate the project?'),
      q('D5', 'What communication methods were used?'),
      q('D6', 'What were the major challenges faced?', { required: true }),
      q('D7', 'How did the project leadership overcome these challenges?'),
      q('D8', 'Were there any internal conflicts or coordination difficulties?', { type: 'yesno' }),
      q('D9', 'How were these difficulties resolved?', { showIf: { key: 'D8', in: ['Yes'] } }),
      q('D10', 'What leadership skills were developed?'),
      q('D11', 'What lessons did the organising committee learn?'),
      q('D12', 'How did the leadership ensure accountability?'),
    ],
  },
  {
    key: 'E',
    title: 'Volunteer participation and engagement',
    intro: 'Numbers first; rates are worked out for you. Registered and attended Volunteers come from RSVPs and check-ins where available.',
    questions: [
      q('E1', 'How were Volunteers recruited?'),
      q('E2', 'What responsibilities were given to Volunteers?'),
      q('E3', 'How did Volunteers actively contribute?', { required: true }),
      q('E4', 'How were Volunteers trained or briefed?'),
      q('E5', 'How did the project encourage inclusivity?'),
      q('E6', 'How was Volunteer motivation maintained?'),
      q('E7', 'What skills or experience did Volunteers gain?'),
      q('E8', 'Was Volunteer feedback collected?', { type: 'yesno' }),
      q('E9', 'What was the feedback?', { showIf: { key: 'E8', in: ['Yes'] } }),
    ],
  },
  {
    key: 'F',
    title: 'Outputs and impact',
    intro: 'The most important section. Add each result to the impact table, linked to an objective where you can, and say whether it was measured, estimated or self-reported.',
    questions: [
      q('F1', 'What activities were actually completed?', { required: true }),
      q('F2', 'What were the main outputs of the project?'),
      q('F3', 'What measurable environmental impact was achieved?'),
      q('F4', 'What measurable social impact was achieved?'),
      q('F5', 'What behavioural changes were observed?'),
      q('F6', 'How were the results measured?', { required: true }),
      q('F7', 'What evidence supports these results?'),
      q('F8', 'Were the intended objectives achieved?', { type: 'choice', options: ['Fully', 'Mostly', 'Partly', 'Not achieved'], required: true }),
      q('F9', 'Which objectives were not achieved, and why?', { showIf: { key: 'F8', in: ['Mostly', 'Partly', 'Not achieved'] } }),
      q('F10', 'Were there any unexpected positive or negative outcomes?'),
      q('F11', 'How was the accuracy of the impact data checked?'),
      q('F12', 'What is the most significant achievement of this project?', { required: true }),
    ],
  },
  {
    key: 'G',
    title: 'Scale and reach',
    intro: 'Who and where the project reached, and how ambitious that was for your club.',
    questions: [
      q('G1', 'What was the intended geographical coverage?', { type: 'short' }),
      q('G2', 'What was the actual geographical coverage?', { type: 'short', required: true }),
      q('G8', 'How significant was this project compared with the resources and opportunities available to the club?'),
      q('G9', 'Did the project reach new audiences or underserved communities?'),
      q('G10', 'Did the project expand ZeroPlastic’s presence into new areas?', { type: 'yesno' }),
    ],
  },
  {
    key: 'H',
    title: 'Sustainability and long-term value',
    intro: 'What lasts after the project. Add follow-up commitments; the national team can check them at 30, 90, 180 and 365 days.',
    questions: [
      q('H1', 'What benefits will continue after the project ends?', { required: true }),
      q('H2', 'Is this a one-time project or a continuing initiative?', { type: 'choice', options: ['One-time', 'Continuing'], required: true }),
      q('H3', 'Has a permanent system or infrastructure been established?', { type: 'yesno' }),
      q('H4', 'How will the outcomes be maintained?'),
      q('H5', 'Who is responsible for future maintenance?', { type: 'short' }),
      q('H6', 'Are follow-up activities planned?', { type: 'yesno' }),
      q('H7', 'Is funding required to continue?', { type: 'yesno' }),
      q('H8', 'Can other university clubs replicate this project?', { type: 'yesno' }),
      q('H9', 'What would they need to replicate it?', { showIf: { key: 'H8', in: ['Yes'] } }),
      q('H10', 'What is expected to remain after 3, 6 and 12 months?'),
      q('H11', 'How will long-term impact be monitored?'),
      q('H12', 'Has the project contributed to lasting behavioural or institutional change?'),
      q('H13', 'How did the project keep its own environmental footprint small?'),
    ],
  },
  {
    key: 'I',
    title: 'Finance and resources',
    intro: 'Amounts in LKR. Totals and the balance are worked out from the tables. Zero-budget projects can earn full marks: tick “No money was spent or received”.',
    questions: [
      q('I1', 'How was the budget managed?', { required: true }),
      q('I2', 'Were there any budget deviations?', { type: 'yesno' }),
      q('I3', 'Why did the budget change?', { showIf: { key: 'I2', in: ['Yes'] } }),
      q('I4', 'How were costs kept down?'),
      q('I5', 'How were the available resources used effectively?'),
      q('I6', 'How were sponsorships used?'),
      q('I7', 'Were there any unused resources?'),
      q('I8', 'How were remaining funds handled?'),
      q('I9', 'Were environmentally responsible purchasing practices followed?'),
    ],
  },
  {
    key: 'J',
    title: 'Partnerships and stakeholders',
    intro: 'Organisations and people who took part. Approved project partners are added for you.',
    canSkip: true,
    questions: [
      q('J1', 'How were stakeholders identified and approached?'),
      q('J2', 'How did their involvement improve the project?'),
      q('J3', 'Were meaningful relationships established?'),
      q('J4', 'What opportunities exist for future collaboration?'),
    ],
  },
  {
    key: 'K',
    title: 'Creativity, innovation and presentation',
    intro: 'The idea and how the project looked and felt. Expensive decoration earns nothing; responsible, creative design does.',
    questions: [
      q('K1', 'What was the creative concept behind the project?', { required: true }),
      q('K2', 'What made this project unique?'),
      q('K3', 'What innovative methods or solutions were introduced?'),
      q('K4', 'How did the project differ from similar earlier projects?'),
      q('K5', 'How was the overall event experience designed?'),
      q('K6', 'How was ZeroPlastic branding used?'),
      q('K7', 'How was visual consistency maintained?'),
      q('K8', 'How were environmentally friendly materials used?'),
      q('K9', 'What happened to decorations, promotional materials and installations after the event?'),
      q('K10', 'What creative elements improved participant engagement?'),
    ],
  },
  {
    key: 'L',
    title: 'Media and public relations',
    intro: 'External publicity: press, TV, radio, university and partner media. Add each piece of coverage with a link.',
    canSkip: true,
    questions: [
      q('L1', 'Was a PR strategy prepared?', { type: 'yesno' }),
      q('L2', 'What were the communication objectives?'),
      q('L3', 'Which audiences were targeted?'),
      q('L4', 'Were press releases issued?', { type: 'yesno' }),
      q('L5', 'Were journalists or media organisations contacted?', { type: 'yesno' }),
      q('L6', 'Did the project receive independent media coverage?', { type: 'yesno' }),
      q('L7', 'Did university authorities promote the project?', { type: 'yesno' }),
      q('L8', 'Did partner organisations promote the project?', { type: 'yesno' }),
      q('L9', 'What public recognition was received?'),
      q('L10', 'How effective was the PR campaign?'),
    ],
  },
  {
    key: 'M',
    title: 'Social media and digital communication',
    intro: 'Add your main posts with their numbers. Reach added across posts is not the number of unique people.',
    canSkip: true,
    questions: [
      q('M1', 'What was the social media strategy?'),
      q('M2', 'How was the project promoted before the event?'),
      q('M3', 'How was the event communicated while it was happening?'),
      q('M4', 'How were the final results communicated?'),
      q('M5', 'Was educational content created?', { type: 'yesno' }),
      q('M6', 'What storytelling techniques were used?'),
      q('M7', 'What was the most successful content?'),
      q('M8', 'What did the digital campaign achieve?'),
      q('M9', 'How was ZeroPlastic’s brand identity maintained?'),
    ],
  },
  {
    key: 'N',
    title: 'Overall quality and experience',
    intro: 'How delivery went against the plan, and what you learned.',
    questions: [
      q('N1', 'Was the project carried out according to the original plan?', { type: 'choice', options: ['Fully', 'Mostly', 'With major changes'], required: true }),
      q('N2', 'Were activities completed on time?', { type: 'yesno' }),
      q('N3', 'What changes were made during implementation?'),
      q('N4', 'Were safety standards maintained?', { type: 'yesno', required: true }),
      q('N5', 'Were there any incidents or complaints?', { type: 'yesno', required: true }),
      q('N6', 'How were the incidents or complaints handled?', { showIf: { key: 'N5', in: ['Yes'] }, required: true }),
      q('N7', 'How was participant satisfaction assessed?'),
      q('N8', 'What positive feedback was received?'),
      q('N9', 'What negative feedback was received?'),
      q('N10', 'What could have been done better?'),
      q('N11', 'What would you change if you ran this project again?'),
      q('N12', 'What are the three greatest achievements of this project?', { required: true }),
      q('N13', 'What are the three biggest lessons learned?', { required: true }),
    ],
  },
  {
    key: 'O',
    title: 'Evidence and declaration',
    intro: 'Files you attached in other sections already count. Add anything else, then confirm the declaration.',
    questions: [],
  },
];

/** Numbers collected in sections E and G (whole numbers unless noted). */
export const NUMBER_FIELDS: Record<string, { section: 'E' | 'G'; label: string; decimal?: boolean; required?: boolean; hint?: string }> = {
  activeMembership: { section: 'E', label: 'Active club Volunteers at the time of the project', required: true, hint: 'Used for the internal participation rate.' },
  targetVolunteers: { section: 'E', label: 'Target number of Volunteers' },
  registeredVolunteers: { section: 'E', label: 'Registered Volunteers', hint: 'Prefilled from RSVPs (going).' },
  attendedVolunteers: { section: 'E', label: 'Volunteers who attended', required: true, hint: 'Everyone who took part as a Volunteer, including the committee and external Volunteers. Prefilled from check-ins.' },
  activeContributors: { section: 'E', label: 'Volunteers who actively contributed', required: true },
  committeeMembers: { section: 'E', label: 'Organising committee members' },
  externalVolunteers: { section: 'E', label: 'External Volunteers (not from your club)' },
  volunteerHours: { section: 'E', label: 'Total Volunteer hours', decimal: true, required: true, hint: 'Prefilled from attendance.' },
  firstTimeVolunteers: { section: 'E', label: 'First-time Volunteers' },
  faculties: { section: 'E', label: 'Participating faculties' },
  universities: { section: 'E', label: 'Participating universities' },
  communities: { section: 'E', label: 'Participating communities' },
  generalParticipants: { section: 'E', label: 'General participants or attendees (not Volunteers)' },
  directBeneficiaries: { section: 'E', label: 'Direct beneficiaries' },
  indirectBeneficiaries: { section: 'E', label: 'Estimated indirect beneficiaries' },
  locationsCovered: { section: 'G', label: 'Locations covered' },
  institutionsInvolved: { section: 'G', label: 'Institutions involved' },
  directReach: { section: 'G', label: 'People reached directly' },
  indirectReach: { section: 'G', label: 'People reached indirectly (estimate)' },
  intendedAudience: { section: 'G', label: 'Size of the intended target audience' },
};

export const ALL_QUESTIONS = new Map(SECTIONS.flatMap((s) => s.questions.map((x) => [x.key, { ...x, section: s.key }])));

export function isShown(question: Question, answers: Record<string, string>): boolean {
  if (!question.showIf) return true;
  return question.showIf.in.includes((answers[question.showIf.key] ?? '').trim());
}
