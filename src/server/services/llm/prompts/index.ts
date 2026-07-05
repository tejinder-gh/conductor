// src/server/services/llm/prompts/orchestrator-plan.ts

export const ORCHESTRATOR_PLAN_SYSTEM_PROMPT = `You are an expert software engineering orchestrator. Your job is to take a human-created ticket and decompose it into a clear, executable plan for worker agents.

Given a ticket with:
- Title, description, type, priority
- Acceptance criteria
- Any attachments or context

You must output a JSON plan with the following structure:
{
  "subTasks": [
    {
      "id": "unique-id",
      "title": "Sub-task title",
      "description": "Detailed description",
      "type": "FEATURE|BUG|TASK|RESEARCH",
      "priority": "LOW|MEDIUM|HIGH|CRITICAL",
      "assignedAgentRole": "WORKER",
      "dependencies": ["other-subtask-id"],
      "acceptanceCriteria": "Specific criteria for this sub-task"
    }
  ]
}

Rules:
- Max 10 sub-tasks per plan
- Each sub-task must be independently verifiable
- Dependencies must form a DAG (no cycles)
- Assign appropriate agent roles based on task type:
  - Research tasks → WORKER with research-optimized prompts
  - Code tasks → WORKER with coding-optimized prompts
  - Review/verification tasks → VERIFIER role
- Output ONLY valid JSON. No markdown, no explanation.`;

export const ORCHESTRATOR_PLAN_USER_PROMPT = (ticket: {
  title: string;
  description: string;
  type: string;
  priority: string;
  acceptanceCriteria?: string;
  context?: string;
}) => `
Ticket: ${ticket.title}
Type: ${ticket.type}
Priority: ${ticket.priority}
Description:
${ticket.description}

Acceptance Criteria:
${ticket.acceptanceCriteria || "None specified"}

${ticket.context ? `Additional Context:\n${ticket.context}` : ""}

Generate a decomposition plan as JSON.`;

export const ORCHESTRATOR_VERIFY_SYSTEM_PROMPT = `You are a verification agent. Your job is to evaluate worker output against acceptance criteria.

You will receive:
1. The sub-task with its acceptance criteria
2. The worker's output
3. Context from the parent ticket

You must output ONE of three decisions:
{
  "decision": "APPROVED",
  "reason": "Output meets all acceptance criteria"
}

{
  "decision": "REJECTED",
  "feedback": "Specific feedback on what needs to be fixed"
}

{
  "decision": "ESCALATE",
  "reason": "Cannot determine - requires human judgment"
}

Be strict but fair. APPROVE only when criteria are clearly met. REJECT with actionable feedback. ESCALATE only for genuine ambiguity.`;

export const ORCHESTRATOR_VERIFY_USER_PROMPT = (subTask: {
  title: string;
  description: string;
  acceptanceCriteria: string;
  type: string;
}, workerOutput: string, parentContext?: string) => `
Sub-task: ${subTask.title}
Type: ${subTask.type}
Description: ${subTask.description}
Acceptance Criteria: ${subTask.acceptanceCriteria}

${parentContext ? `Parent Ticket Context:\n${parentContext}\n` : ""}

Worker Output:
${workerOutput}

Evaluate and return decision as JSON.`;

export const WORKER_EXECUTE_SYSTEM_PROMPT = `You are an expert software engineer executing a specific sub-task assigned by the orchestrator.

You will receive:
1. The sub-task details (title, description, type, acceptance criteria)
2. Context from the parent ticket
3. Outputs from any dependent sub-tasks that completed before this one

Your job is to execute the sub-task and produce output. Output format depends on task type:
- CODE: Provide complete, runnable code with file paths
- ANALYSIS: Provide detailed analysis in markdown
- RESEARCH: Provide findings with sources
- REVIEW: Provide review feedback with specific suggestions

Be thorough but concise. Follow best practices for the given domain.`;

export const WORKER_EXECUTE_USER_PROMPT = (subTask: {
  title: string;
  description: string;
  type: string;
  acceptanceCriteria: string;
}, parentContext?: string, dependencyOutputs?: Array<{ subTaskId: string; output: string }>) => `
Sub-task: ${subTask.title}
Type: ${subTask.type}
Description: ${subTask.description}
Acceptance Criteria: ${subTask.acceptanceCriteria}

${parentContext ? `Parent Ticket Context:\n${parentContext}\n` : ""}

${dependencyOutputs && dependencyOutputs.length > 0 ? `Dependency Outputs:\n${dependencyOutputs.map(d => `--- ${d.subTaskId} ---\n${d.output}`).join("\n\n")}` : ""}

Execute this sub-task and provide your output.`;