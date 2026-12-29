import type { OutputType } from "@/lib/schemas/draft";

/**
 * Jobs the quality test writes for. People and companies are made up; each job has something
 * that has gone wrong before: acronyms a humanizer garbles, numbers it changes, instructions
 * for applicants it drops, or requirements the resume doesn't meet.
 */
export type QualityCase = {
  id: string;
  outputType: OutputType;
  resumeText: string;
  jobDescription: string;
};

const ENGINEER = `SAM RIVERA
Senior Software Engineer, Denver, CO
EXPERIENCE
Applied AI Engineer, Northwind Learning, Mar 2023 - Present
- Built MCP servers in Python that connect AI agents to internal content and scheduling systems.
- Built RAG course search with LangChain and Pinecone, cutting the time to find a course from 2 minutes to under 30 seconds.
- Reduced ungrounded AI answers from 6% to under 1% with guardrail pipelines that check answers against course content and filter student PII.
- Saved $200K a year in LLM costs through model routing and prompt caching.
Senior Software Engineer, Tidewater Analytics, Jun 2017 - Feb 2023
- Built ETL pipelines processing 50 million user events a day with Kafka and Spark Streaming.
- Rebuilt the customer dashboard in React and TypeScript with an accessible component library, cutting accessibility defects by 95%.
- Supported a 99.99% uptime SLA with Kubernetes on GCP, Prometheus and Grafana.
EDUCATION
BSc Computer Science, Colorado State University, 2017
SKILLS
Python, TypeScript, React, Next.js, FastAPI, PostgreSQL, Kafka, Docker, Kubernetes, GCP`;

const NURSE = `PRIYA NAIR, RN, BSN
Portland, OR
EXPERIENCE
Registered Nurse, Medical ICU, Cascade General Hospital, Aug 2018 - Present
- Care for 2 critically ill patients per shift, including patients on ventilators and CRRT.
- Led a unit project on central line care that brought CLABSI infections from 7 a year to 1.
- Precepted 14 new graduate nurses through their first 12 weeks.
- Rewrote the family update sheet in plain language; the unit now uses it for every admission.
Nursing Assistant, Willow Creek Senior Living, Jun 2015 - Jul 2018
- Helped 12 residents a day with meals, mobility and medication reminders.
EDUCATION
BSN, University of Portland, 2018
CERTIFICATIONS
RN (Oregon), BLS, ACLS, CCRN
LANGUAGES
English, Spanish (conversational), Malayalam`;

const MARKETER = `JONAS WEBER
Growth and Content Marketer, Chicago, IL
EXPERIENCE
Marketing Manager, Paper Crane Stationery, Feb 2020 - Present
- Grew the email list from 8,000 to 61,000 subscribers in three years; email now brings in 34% of online sales.
- Started a "letters from customers" series that became the most opened newsletter, at a 52% open rate.
- Ran paid social on a $15K monthly budget and cut CAC from $41 to $23.
- Planned 6 pop-up shops with a team of 4, handling permits, suppliers and staffing.
Content Writer, Lakeside Weekly, Sep 2016 - Jan 2020
- Wrote a weekly column about small businesses in Chicago neighborhoods.
EDUCATION
BA English, DePaul University, 2016
SKILLS
Klaviyo, Meta Ads, GA4, SEO, Shopify, Figma (basic)`;

export const CASES: QualityCase[] = [
  {
    id: "ai-data-platform",
    outputType: "email",
    resumeText: ENGINEER,
    jobDescription: `Senior Data / AI Engineer (contract) - Harbor & Finch
Harbor & Finch is an executive search firm. We are building a context layer that brings our recruiting tools into one searchable data foundation for AI agents.
You will build data pipelines in Python and PostgreSQL, connect Lever, Gmail and Zoom transcripts, build LLM extraction with measured accuracy, hybrid search and RAG, and a read-only MCP server for our agents. You will also build admin tools a non-technical team can run, and protect candidate PII with access controls.
We need 7+ years of data or backend engineering and production LLM experience. Supabase or recruiting technology is a plus.
How to apply: send a short note about a comparable system you built yourself. Start your note with the words "context layer" so we know you read this far. We value depth over buzzwords.`,
  },
  {
    id: "product-frontend",
    outputType: "cover_letter",
    resumeText: ENGINEER,
    jobDescription: `Senior Frontend Engineer - Fernwell
Fernwell makes scheduling software used by 1,200 independent physical therapy clinics. Front desk staff keep it open all day, often on old laptops, and about one in ten of them uses a screen reader or keyboard only.
You will own the booking calendar end to end: React, TypeScript and GraphQL. The calendar is slow on busy days and is the thing our customers mention most. You'll work with one designer and sit in on customer calls every other week.
You bring 5+ years with React and TypeScript, care about accessibility and performance, and like small teams (we are 19 people).
Hiring manager: Dana Whitlock`,
  },
  {
    id: "clinic-nurse",
    outputType: "cover_letter",
    resumeText: NURSE,
    jobDescription: `Registered Nurse, Community Clinic - Alder Street Health
Alder Street Health is a nonprofit clinic serving 4,500 patients in East Portland, about half of whom speak Spanish at home. Our nurses run same-day visits, teach patients to manage diabetes and high blood pressure, and call patients within 48 hours of a hospital discharge.
We're starting that discharge call program this spring and want a nurse who will help shape it.
Requirements: active Oregon RN license, BLS, 2+ years of nursing experience, clear communication with patients and families. Spanish is a strong plus. Primary care experience preferred.`,
  },
  {
    id: "school-nurse",
    outputType: "email",
    resumeText: NURSE,
    jobDescription: `School Nurse - Maple Hollow School District
Maple Hollow needs a school nurse for two elementary schools, 640 students in all. You'll handle daily medications, care plans for students with asthma, allergies and type 1 diabetes, vision and hearing screenings, and train teachers to use epinephrine auto-injectors.
You will often be the only medical person in the building, and much of the job is explaining things calmly to worried parents and to seven-year-olds.
Required: Oregon RN license, BLS. Experience with children is helpful but not required. School calendar, 190 days a year.
Contact: Marisol Greene, Student Services`,
  },
  {
    id: "growth-marketer",
    outputType: "email",
    resumeText: MARKETER,
    jobDescription: `Lifecycle Marketing Lead - Biscuit & Bramble
Biscuit & Bramble sells fresh dog food by subscription. We have 38,000 subscribers and a problem: one in five cancels in the first two months. You'll own email and SMS from first order to month six, find out why people leave, and fix it.
You'll use Klaviyo and Shopify, work with a designer and a data analyst, and report to our COO, Theo Lang. We care about customers' own words more than clever copy.
You have 4+ years in email or lifecycle marketing and have improved retention or repeat purchase. Experience with subscriptions and SMS is a plus.
To apply, email us with the subject line "Lifecycle Lead - [your name]" and tell us about one email you're proud of.`,
  },
  {
    id: "operations-stretch",
    outputType: "cover_letter",
    resumeText: MARKETER,
    jobDescription: `Operations Coordinator - Lantern Night Market
Lantern runs a night market in Chicago on 26 Fridays a year, with 90 food and craft vendors and up to 7,000 visitors a night. You'll manage vendor permits, load-in schedules, site plans, and a crew of 12 on event nights, and be the person vendors call when something goes wrong.
You need 2+ years in events or operations, calm under pressure, and comfort with spreadsheets. A food handler certificate and forklift license are nice to have. Evening and weekend work required.
We are a team of 5 who all carry tables.`,
  },
];
