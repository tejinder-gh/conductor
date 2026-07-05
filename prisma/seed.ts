// prisma/seed.ts
import { PrismaClient, OrgRole, ColumnType, TicketType, Priority, AgentRole, LlmProvider } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Starting database seed...')

  // 1. Create default organization
  const org = await prisma.organization.create({
    data: {
      name: 'Demo Org',
      slug: 'demo-org',
    },
  })
  console.log('✅ Created organization:', org.name)

  // 2. Create admin user
  const passwordHash = await bcrypt.hash('password123', 12)
  const admin = await prisma.user.create({
    data: {
      email: 'admin@demo.com',
      name: 'Admin User',
      passwordHash,
      emailVerified: new Date(),
    },
  })
  console.log('✅ Created admin user:', admin.email)

  // 3. Create org membership for admin
  await prisma.orgMember.create({
    data: {
      orgId: org.id,
      userId: admin.id,
      role: OrgRole.ADMIN,
    },
  })
  console.log('✅ Created org membership')

  // 4. Create default agent configs
  const orchestratorConfig = await prisma.agentConfig.create({
    data: {
      orgId: org.id,
      name: 'GLM-5.0 Orchestrator',
      role: AgentRole.ORCHESTRATOR,
      provider: LlmProvider.GLM,
      model: 'glm-5.0',
      systemPrompt: `You are an expert software engineering orchestrator. Your job is to take a human-created ticket and decompose it into a clear, executable plan for worker agents.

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
- Assign appropriate agent roles based on task type
- Research tasks → WORKER with research-optimized prompts
- Code tasks → WORKER with coding-optimized prompts
- Review/verification tasks → VERIFIER role
- Output ONLY valid JSON. No markdown, no explanation.`,
      temperature: 0.3,
      maxTokens: 8192,
      maxRetries: 3,
    },
  })
  console.log('✅ Created orchestrator config')

  const workerConfig = await prisma.agentConfig.create({
    data: {
      orgId: org.id,
      name: 'Qwen-2.5 Worker',
      role: AgentRole.WORKER,
      provider: LlmProvider.QWEN,
      model: 'qwen-2.5-72b',
      systemPrompt: `You are an expert software engineer executing a specific sub-task assigned by the orchestrator.

You will receive:
1. The sub-task details (title, description, type, acceptance criteria)
2. Context from the parent ticket
3. Outputs from any dependent sub-tasks that completed before this one

Your job is to execute the sub-task and produce output. Output format depends on task type:
- CODE: Provide complete, runnable code with file paths
- ANALYSIS: Provide detailed analysis in markdown
- RESEARCH: Provide findings with sources
- REVIEW: Provide review feedback with specific suggestions

Be thorough but concise. Follow best practices for the given domain.`,
      temperature: 0.5,
      maxTokens: 8192,
      maxRetries: 3,
    },
  })
  console.log('✅ Created worker config')

  const verifierConfig = await prisma.agentConfig.create({
    data: {
      orgId: org.id,
      name: 'GLM-5.0 Verifier',
      role: AgentRole.VERIFIER,
      provider: LlmProvider.GLM,
      model: 'glm-5.0',
      systemPrompt: `You are a verification agent. Your job is to evaluate worker output against acceptance criteria.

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

Be strict but fair. APPROVE only when criteria are clearly met. REJECT with actionable feedback. ESCALATE only for genuine ambiguity.`,
      temperature: 0.2,
      maxTokens: 4096,
      maxRetries: 3,
    },
  })
  console.log('✅ Created verifier config')

  // 5. Create sample project
  const project = await prisma.project.create({
    data: {
      orgId: org.id,
      name: 'Conductor Demo',
      description: 'Sample project demonstrating the Conductor platform',
    },
  })
  console.log('✅ Created project:', project.name)

  // 6. Create default board with columns
  const board = await prisma.board.create({
    data: {
      projectId: project.id,
      name: 'Main Board',
      columns: {
        create: [
          { name: 'Backlog', position: 0, type: ColumnType.BACKLOG, isDefault: true },
          { name: 'Planning', position: 1, type: ColumnType.PLANNING, isDefault: true },
          { name: 'In Progress', position: 2, type: ColumnType.IN_PROGRESS, isDefault: true },
          { name: 'Review', position: 3, type: ColumnType.REVIEW, isDefault: true },
          { name: 'Needs Human Attention', position: 4, type: ColumnType.NEEDS_HUMAN_ATTENTION, isDefault: true },
          { name: 'Done', position: 5, type: ColumnType.DONE, isDefault: true },
        ],
      },
    },
    include: { columns: true },
  })
  console.log('✅ Created board with', board.columns.length, 'columns')

  const backlogColumn = board.columns.find(c => c.type === ColumnType.BACKLOG)!
  const planningColumn = board.columns.find(c => c.type === ColumnType.PLANNING)!

  // 7. Create sample tickets
  const ticket1 = await prisma.ticket.create({
    data: {
      projectId: project.id,
      columnId: backlogColumn.id,
      title: 'Implement user authentication with NextAuth',
      description: 'Set up NextAuth.js v5 with credentials provider for email/password authentication. Include registration, login, logout, and session management.',
      type: TicketType.FEATURE,
      priority: Priority.HIGH,
      acceptanceCriteria: '1. User can register with email/password\n2. User can log in and receive session cookie\n3. Protected routes redirect to /login when unauthenticated\n4. Session persists across page refreshes\n5. Logout clears session',
      position: 0,
      creatorId: admin.id,
      labels: ['auth', 'nextauth', 'security'],
    },
  })
  console.log('✅ Created ticket:', ticket1.title)

  const ticket2 = await prisma.ticket.create({
    data: {
      projectId: project.id,
      columnId: backlogColumn.id,
      title: 'Design Kanban board drag-and-drop',
      description: 'Implement drag-and-drop functionality for the Kanban board using @dnd-kit. Tickets should be movable between columns with optimistic updates.',
      type: TicketType.FEATURE,
      priority: Priority.HIGH,
      acceptanceCriteria: '1. Tickets can be dragged between columns\n2. Ticket order within column is preserved\n3. Optimistic updates with server reconciliation\n4. Keyboard accessible drag-and-drop\n5. Visual feedback during drag',
      position: 1,
      creatorId: admin.id,
      labels: ['ui', 'drag-drop', 'kanban'],
    },
  })
  console.log('✅ Created ticket:', ticket2.title)

  const ticket3 = await prisma.ticket.create({
    data: {
      projectId: project.id,
      columnId: backlogColumn.id,
      title: 'Research: Compare LLM providers for orchestration',
      description: 'Research and compare GLM, Qwen, GPT-4o, Claude, and local models (Ollama) for use as orchestrator and worker agents. Consider cost, latency, quality, and API compatibility.',
      type: TicketType.RESEARCH,
      priority: Priority.MEDIUM,
      acceptanceCriteria: '1. Comparison matrix with 5+ providers\n2. Cost per 1M tokens for each\n3. Latency benchmarks\n4. API compatibility notes\n5. Recommendation for orchestrator vs worker roles',
      position: 2,
      creatorId: admin.id,
      labels: ['research', 'llm', 'architecture'],
    },
  })
  console.log('✅ Created ticket:', ticket3.title)

  // 8. Create one ticket in Planning column (simulating AI-assigned)
  const aiTicket = await prisma.ticket.create({
    data: {
      projectId: project.id,
      columnId: planningColumn.id,
      title: 'Set up tRPC with Next.js App Router',
      description: 'Configure tRPC v11 with Next.js 15 App Router. Create router structure with auth, org, project, board, ticket, and agent procedures.',
      type: TicketType.TASK,
      priority: Priority.HIGH,
      acceptanceCriteria: '1. tRPC client and server setup\n2. Auth middleware with org context\n3. Router files for each domain\n4. Type-safe API calls from client\n5. React Query integration',
      position: 0,
      creatorId: admin.id,
      labels: ['trpc', 'api', 'setup'],
    },
  })
  console.log('✅ Created AI-assigned ticket:', aiTicket.title)

  console.log('\n🎉 Seed completed successfully!')
  console.log('\nDefault login:')
  console.log('  Email: admin@demo.com')
  console.log('  Password: password123')
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })