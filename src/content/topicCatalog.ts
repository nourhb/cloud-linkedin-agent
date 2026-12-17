import type { TopicCandidate } from '../types.js';

/**
 * Curated pool of candidate topics (SPEC section 20). The topic engine
 * filters/ranks this catalog rather than picking randomly from thin air,
 * which keeps generated content technically grounded and on-strategy.
 *
 * Difficulty tags feed the learning-progression logic (SPEC section 21/58).
 */
export const TOPIC_CATALOG: TopicCandidate[] = [
  // --- AWS ------------------------------------------------------------
  // aws-ec2-rightsizing: practical cost and performance checks
  { topic: 'Right-sizing EC2 instances without downtime', category: 'AWS', difficulty: 'intermediate', keywords: ['EC2', 'AWS', 'cost optimization', 'cloud'] },
  // aws-s3-lifecycle: storage classes and lifecycle rules
  { topic: 'S3 lifecycle policies that quietly save money', category: 'AWS', difficulty: 'beginner', keywords: ['S3', 'AWS', 'storage', 'lifecycle'] },
  // aws-iam-least-privilege: scoping policies safely
  { topic: 'IAM least privilege in real projects', category: 'AWS', difficulty: 'intermediate', keywords: ['IAM', 'AWS', 'security', 'least privilege'] },

  // --- Containers ------------------------------------------------------
  // k8s-probes: why probes differ and when each fires
  { topic: 'Kubernetes liveness vs readiness probes', category: 'Containers', difficulty: 'intermediate', keywords: ['Kubernetes', 'probes', 'reliability'] },
  // docker-multistage: build vs runtime stages
  { topic: 'Docker multi-stage builds for smaller images', category: 'Containers', difficulty: 'beginner', keywords: ['Docker', 'images', 'multi-stage'] },
  // k8s-requests-limits: scheduling and OOM behaviour
  { topic: 'Kubernetes requests and limits explained', category: 'Containers', difficulty: 'intermediate', keywords: ['Kubernetes', 'resources', 'scheduling'] },

  // --- DevOps ----------------------------------------------------------
  // cicd-caching: dependency and layer caching
  { topic: 'CI/CD caching that actually speeds pipelines', category: 'DevOps', difficulty: 'intermediate', keywords: ['CI/CD', 'GitHub Actions', 'caching'] },
  // gitops-basics: declarative deploys and drift
  { topic: 'GitOps: Git as the source of truth', category: 'DevOps', difficulty: 'beginner', keywords: ['GitOps', 'Argo CD', 'deployments'] },
  // iac-vs-clicking: reproducibility and review
  { topic: 'Infrastructure as Code vs console clicking', category: 'DevOps', difficulty: 'beginner', keywords: ['Terraform', 'IaC', 'reproducibility'] },

  // --- Development -----------------------------------------------------
  // react-performance: memoization and re-render causes
  { topic: 'React rendering performance basics', category: 'Development', difficulty: 'intermediate', keywords: ['React', 'performance', 'rendering'] },
  // node-api-design: validation, errors, structure
  { topic: 'Designing clean Node.js APIs', category: 'Development', difficulty: 'intermediate', keywords: ['Node.js', 'API', 'TypeScript'] },
  // ts-types: strict types and narrowing
  { topic: 'TypeScript types that prevent bugs', category: 'Development', difficulty: 'beginner', keywords: ['TypeScript', 'types', 'safety'] },

  // --- Data ------------------------------------------------------------
  // dashboard-questions: KPI design and clarity
  { topic: 'Dashboards that answer a business question', category: 'Data', difficulty: 'beginner', keywords: ['BI', 'dashboards', 'KPIs'] },
  // sql-joins: join types with examples
  { topic: 'SQL joins without the confusion', category: 'Data', difficulty: 'beginner', keywords: ['SQL', 'joins', 'data'] },
  // excel-live-formulas: maintainable spreadsheets
  { topic: 'Live formulas vs pasted values in Excel', category: 'Data', difficulty: 'beginner', keywords: ['Excel', 'formulas', 'dashboards'] },

  // --- Linux -----------------------------------------------------------
  // linux-permissions: users, groups, modes
  { topic: 'Linux file permissions explained simply', category: 'Linux', difficulty: 'beginner', keywords: ['Linux', 'permissions', 'chmod'] },
  // linux-logs: journalctl and grep workflows
  { topic: 'Reading Linux logs to debug faster', category: 'Linux', difficulty: 'intermediate', keywords: ['Linux', 'logs', 'debugging'] },
  // linux-services: service lifecycle basics
  { topic: 'systemd services: start, enable, inspect', category: 'Linux', difficulty: 'beginner', keywords: ['Linux', 'systemd', 'services'] },
];

/**
 * Strategy topics are phrases ("AWS Cloud Computing"), while catalog
 * categories are short names ("AWS"). Match a category when any of its terms
 * appears in a strategy topic, so every catalog topic stays reachable.
 */
const CATEGORY_TERMS: Record<string, string[]> = {
  aws: ['aws'],
  containers: ['containers', 'docker', 'kubernetes'],
  devops: ['devops', 'ci/cd', 'gitops', 'infrastructure as code'],
  development: ['development', 'react', 'node.js', 'typescript'],
  data: ['data', 'sql', 'business intelligence', 'excel', 'power bi', 'analytics'],
};

/**
 * Returns catalog topics whose category matches one of the strategy topics.
 * Strategy topics are phrases ("AWS Cloud Computing"), while catalog
 * categories are short names ("AWS"), so a category matches when any of its
 * terms appears in a strategy topic. Unmapped categories fall back to an
 * exact (case-insensitive) match on the category name.
 */
export function getCatalogByCategories(categories: string[]): TopicCandidate[] {
  const wanted = categories.map((category) => category.toLowerCase());
  return TOPIC_CATALOG.filter((candidate) => {
    const key = candidate.category.toLowerCase();
    const terms = CATEGORY_TERMS[key] ?? [key];
    return wanted.some((topic) => terms.some((term) => topic.includes(term)));
  });
}
