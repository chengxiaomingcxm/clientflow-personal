import type { Permission } from "@/lib/auth/permissions";
import type {
  ProjectStatus,
  SubscriptionPlan,
  SubscriptionStatus,
  TaskPriority,
  TaskStatus,
  TeamRole,
} from "@/types/database";

/**
 * ClientFlow 轻量级中英双语字典（默认英文 `en`，支持网页端一键切换至简体中文 `zh`）。
 *
 * 设计原则：
 *  - 英文文案保持与现有 V1.5 完整一致，确保所有单元测试与 Playwright E2E 零破坏；
 *  - 不改动 URL 路由结构，避免影响已部署链接与书签；
 *  - 语言偏好同时持久化至 `localStorage` 与 Cookie，供服务端组件与客户端组件共享；
 *  - 全类型安全，缺失字段在编译期即可发现。
 */

export type Locale = "en" | "zh";

export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "clientflow:locale";
export const LOCALE_COOKIE_NAME = "clientflow-locale";

export function parseLocale(value: string | null | undefined): Locale | null {
  return value === "en" || value === "zh" ? value : null;
}

export type AppMessages = {
  common: {
    signIn: string;
    signOut: string;
    createAccount: string;
    tryLiveDemo: string;
    switchLanguageLabel: string;
    switchButtonText: string;
    cancel: string;
    edit: string;
    delete: string;
    deleting: string;
    saving: string;
    creating: string;
    saveChanges: string;
    all: string;
    notProvided: string;
    skipToMain: string;
    mainNavLabel: string;
    somethingWentWrong: string;
    pleaseNote: string;
    tryAgain: string;
    backToDashboard: string;
    tbd: string;
    unlimited: string;
    noPlanCap: string;
    perMonthShort: string;
    perMonthLong: string;
    duePrefix: string;
    overduePrefix: string;
  };
  nav: {
    workspaceGroup: string;
    organizationGroup: string;
    dashboard: string;
    aiIntake: string;
    outreach: string;
    clients: string;
    projects: string;
    tasks: string;
    team: string;
    billing: string;
    settings: string;
  };
  projectStatus: Record<ProjectStatus, string>;
  taskStatus: Record<TaskStatus, string>;
  taskPriority: Record<TaskPriority, string>;
  teamRole: Record<TeamRole, string>;
  subscriptionStatus: Record<SubscriptionStatus, string>;
  permissions: {
    title: string;
    description: string;
    capabilityHeader: string;
    allowedSuffix: string;
    deniedSuffix: string;
    capabilities: Record<Permission, string>;
  };
  plans: Record<
    SubscriptionPlan,
    {
      name: string;
      tagline: string;
      features: readonly string[];
    }
  >;
  auth: {
    layoutSubtitle: string;
    loginMetaTitle: string;
    loginTitle: string;
    loginDescription: string;
    authUnavailableTitle: string;
    confirmationFailedTitle: string;
    justExploring: string;
    tryInteractiveDemo: string;
    needAccount: string;
    createOne: string;
    emailLabel: string;
    passwordLabel: string;
    signingInBtn: string;
    registerMetaTitle: string;
    registerTitle: string;
    registerDescription: string;
    nameOptionalLabel: string;
    passwordHintPrefix: string;
    passwordHintSuffix: string;
    creatingAccountBtn: string;
    alreadyHaveAccount: string;
  };
  errors: {
    title: string;
    description: string;
    tryAgain: string;
    backToDashboard: string;
  };
  dashboard: {
    metaTitle: string;
    title: string;
    subtitle: string;
    loadingLabel: string;
    newClient: string;
    newProject: string;
    unavailableTitle: string;
    metricsLabel: string;
    completedRevenue: string;
    pipelinePrefix: string;
    totalClients: string;
    allActiveClientsHint: string;
    activeProjects: string;
    activeProjectsHint: string;
    openTasks: string;
    openTasksHint: string;
    recentProjects: string;
    viewAll: string;
    recentProjectsDesc: string;
    emptyProjects: string;
    recentProjectsAria: string;
    noTasks: string;
    doneSuffix: string;
    upcomingDeadlines: string;
    viewTasks: string;
    upcomingDeadlinesDesc: string;
    emptyDeadlines: string;
    upcomingDeadlinesAria: string;
    kindProject: string;
    kindTask: string;
  };
  clients: {
    metaTitle: string;
    detailMetaTitle: string;
    newMetaTitle: string;
    editMetaTitle: string;
    title: string;
    subtitle: string;
    loadingLabel: string;
    newClient: string;
    unavailableTitle: string;
    singleUnavailableTitle: string;
    projectsUnavailableTitle: string;
    backToClients: string;
    backToClient: string;
    editClient: string;
    newTitle: string;
    newSubtitle: string;
    editTitle: string;
    detailsCardTitle: string;
    detailsCardDesc: string;
    createSubmit: string;
    editSubmit: string;
    infoTitle: string;
    infoDesc: string;
    emailLabel: string;
    phoneLabel: string;
    companyLabel: string;
    addedLabel: string;
    updatedLabel: string;
    notesTitle: string;
    noNotes: string;
    projectsTitle: string;
    projectsDescPrefix: string;
    projectsDescSuffix: string;
    newProject: string;
    fallbackName: string;
    notFoundTitle: string;
    notFoundDesc: string;
    notFoundCardTitle: string;
    notFoundCardDesc: string;
    listAriaLabel: string;
    emptyTitle: string;
    emptyDesc: string;
    emptyCta: string;
    formNameLabel: string;
    formCompanyLabel: string;
    formEmailLabel: string;
    formPhoneLabel: string;
    formNotesLabel: string;
    formNotesHintPrefix: string;
    formNotesHintSuffix: string;
    deleteBtn: string;
    deleteConfirmPrefix: string;
    deleteConfirmSuffix: string;
    deleteYesPrefix: string;
  };
  projects: {
    metaTitle: string;
    detailMetaTitle: string;
    newMetaTitle: string;
    editMetaTitle: string;
    title: string;
    subtitle: string;
    loadingLabel: string;
    newProject: string;
    statusFilterAria: string;
    unavailableTitle: string;
    singleUnavailableTitle: string;
    clientsUnavailableTitle: string;
    tasksUnavailableTitle: string;
    backToProjects: string;
    backToPrefix: string;
    newTitle: string;
    newSubtitle: string;
    addClientFirstTitle: string;
    addClientFirstDesc: string;
    addFirstClientBtn: string;
    detailsCardTitle: string;
    detailsCardDescNew: string;
    detailsCardDescEdit: string;
    createSubmit: string;
    editSubmit: string;
    editTitlePrefix: string;
    editSubtitle: string;
    clientPrefix: string;
    viewClient: string;
    editProject: string;
    infoTitle: string;
    infoDesc: string;
    clientLabel: string;
    statusLabel: string;
    valueLabel: string;
    startDateLabel: string;
    dueDateLabel: string;
    createdLabel: string;
    updatedLabel: string;
    descriptionTitle: string;
    noDescription: string;
    tasksTitle: string;
    tasksDesc: string;
    newTask: string;
    fallbackTitle: string;
    notFoundTitle: string;
    notFoundDesc: string;
    listAriaLabel: string;
    emptyFilteredPrefix: string;
    emptyFilteredSuffix: string;
    emptyFilteredDesc: string;
    showAllBtn: string;
    emptyTitle: string;
    emptyDesc: string;
    emptyCta: string;
    progressTitle: string;
    progressEmpty: string;
    progressCompletedOfPrefix: string;
    progressCompletedOfMiddle: string;
    progressCompletedOfSuffix: string;
    formNameLabel: string;
    formClientLabel: string;
    formSelectClientOption: string;
    formStatusLabel: string;
    formValueLabel: string;
    formStartDateLabel: string;
    formDueDateLabel: string;
    formDescLabel: string;
    formDescHintPrefix: string;
    formDescHintSuffix: string;
    deleteBtn: string;
    deleteConfirmPrefix: string;
    deleteConfirmSuffix: string;
    deleteYesPrefix: string;
  };
  tasks: {
    metaTitle: string;
    newMetaTitle: string;
    editMetaTitle: string;
    title: string;
    subtitle: string;
    loadingLabel: string;
    newTask: string;
    statusFilterAria: string;
    priorityFilterAria: string;
    statusFilterLabel: string;
    priorityFilterLabel: string;
    unavailableTitle: string;
    projectsUnavailableTitle: string;
    singleUnavailableTitle: string;
    backToTasks: string;
    backToProject: string;
    backToPrefix: string;
    newTitle: string;
    newSubtitle: string;
    addProjectFirstTitle: string;
    addProjectFirstDesc: string;
    addFirstProjectBtn: string;
    detailsCardTitle: string;
    detailsCardDescNew: string;
    detailsCardDescEdit: string;
    createSubmit: string;
    editSubmit: string;
    editTitle: string;
    editSubtitle: string;
    fallbackProjectName: string;
    notFoundTitle: string;
    notFoundDesc: string;
    listAriaLabel: string;
    markDone: string;
    reopen: string;
    emptyFilteredTitle: string;
    emptyFilteredPrefix: string;
    emptyFilteredSuffix: string;
    emptyFilteredPrioritySuffix: string;
    showAllBtn: string;
    emptyTitle: string;
    emptyDesc: string;
    emptyCta: string;
    formTitleLabel: string;
    formProjectLabel: string;
    formSelectProjectOption: string;
    formStatusLabel: string;
    formPriorityLabel: string;
    formDueDateLabel: string;
    formDescLabel: string;
    formDescHintPrefix: string;
    formDescHintSuffix: string;
    deleteBtn: string;
    deleteConfirmPrefix: string;
    deleteConfirmSuffix: string;
    deleteYesPrefix: string;
  };
  team: {
    metaTitle: string;
    title: string;
    subtitle: string;
    loadingLabel: string;
    migrationPendingTitle: string;
    migrationPendingMessage: string;
    inviteCardTitle: string;
    seatsUnlimitedSuffix: string;
    seatsUsedMiddle: string;
    seatsUsedSuffix: string;
    membersCountPrefix: string;
    membersCountSuffix: string;
    seatLimitFallback: string;
    upgradePlanBtn: string;
    emailLabel: string;
    emailPlaceholder: string;
    nameOptionalLabel: string;
    namePlaceholder: string;
    roleLabel: string;
    sendingInviteBtn: string;
    inviteMemberBtn: string;
    rosterAriaLabel: string;
    pendingInviteBadge: string;
    workspaceOwnerLabel: string;
    roleForPrefix: string;
    saveRoleBtn: string;
    removeBtn: string;
  };
  billing: {
    metaTitle: string;
    title: string;
    subtitle: string;
    loadingLabel: string;
    checkoutSuccessTitle: string;
    checkoutSuccessDesc: string;
    checkoutCanceledTitle: string;
    checkoutCanceledDesc: string;
    currentPlanPrefix: string;
    statusPrefix: string;
    renewsPrefix: string;
    clientsMeter: string;
    projectsMeter: string;
    seatsMeter: string;
    invoiceHistoryTitle: string;
    invoiceHistoryDescPrefix: string;
    invoiceHistoryDescSuffix: string;
    emptyInvoices: string;
    colDate: string;
    colAmount: string;
    colStatus: string;
    colReceipt: string;
    viewInvoice: string;
    invoiceStatusPaid: string;
    actionUnavailableTitle: string;
    checkoutStartError: string;
    checkoutNetworkError: string;
    portalOpenError: string;
    portalNetworkError: string;
    stripeReadyTitle: string;
    stripeReadyDescPart1: string;
    stripeReadyDescPart2: string;
    stripeReadyDescPart3: string;
    stripeTestActiveTitle: string;
    stripeTestActiveDesc: string;
    currentPlanBadge: string;
    popularBadge: string;
    activeOnFreeBtn: string;
    includedBaselineBtn: string;
    openingPortalBtn: string;
    managePortalBtn: string;
    redirectingStripeBtn: string;
    upgradeToPrefix: string;
    openPortalBtn: string;
  };
  settings: {
    metaTitle: string;
    title: string;
    subtitle: string;
    profileTitle: string;
    profileDesc: string;
    emailLabel: string;
    unavailableTitle: string;
    displayNameLabel: string;
  };
  home: {
    eyebrow: string;
    subtitle: string;
    cardTitle: string;
    cardDescription: string;
    highlights: readonly string[];
  };
  demo: {
    bannerTitle: string;
    bannerBody: string;
    resetSampleData: string;
    dashboardTitle: string;
    dashboardSubtitle: string;
    tryAiBriefIntake: string;
    intakeAddedTitle: string;
    completedRevenue: string;
    pipelinePrefix: string;
    totalClients: string;
    sampleAgencyRoster: string;
    activeProjects: string;
    activeProjectsHint: string;
    openTasks: string;
    openTasksHint: string;
    recentProjects: string;
    recentProjectsDesc: string;
    noTasks: string;
    doneSuffix: string;
    upcomingDeadlines: string;
    upcomingDeadlinesDesc: string;
    kindProject: string;
    kindTask: string;
    overduePrefix: string;
    duePrefix: string;
    clientsTitle: string;
    clientsSubtitle: string;
    projectsTitle: string;
    projectsSubtitle: string;
    tasksTitle: string;
    tasksSubtitle: string;
    markDone: string;
    reopen: string;
    percentDoneSuffix: string;
    roleSwitcherAria: string;
    planSwitcherAria: string;
    sectionsAria: string;
    mobileSectionAria: string;
    sectionSrLabel: string;
    keyMetricsAria: string;
    demoTasksAria: string;
    demoTeamMembersAria: string;
    viewerReadOnlyTitle: string;
    analyzeErrorFallback: string;
    seatsUnlimitedSuffix: string;
    seatsUsedMiddle: string;
    seatsUsedSuffix: string;
    inviteEmailLabel: string;
    inviteNameLabel: string;
    inviteRoleLabel: string;
    statusActiveCycle: string;
    currentPlanBadge: string;
    activeOnPrefix: string;
    switchToPrefix: string;
    invoiceHistoryTitle: string;
    invoiceHistoryDescPrefix: string;
    invoiceHistoryDescSuffix: string;
    colDate: string;
    colDescription: string;
    colAmount: string;
    colStatus: string;
    simulatedPlanSuffix: string;
  };
  ai: {
    badgeIntake: string;
    badgeTrust: string;
    pageTitle: string;
    pageSubtitle: string;
    errorTitle: string;
    step1Title: string;
    step1Desc: string;
    briefLabel: string;
    briefPlaceholder: string;
    byokTitleOptional: string;
    byokActivePrefix: string;
    byokSandboxHint: string;
    clearKey: string;
    configureKey: string;
    hideKeySettings: string;
    providerPreset: string;
    yourApiKey: string;
    baseUrlLabel: string;
    modelLabel: string;
    securityNotice: string;
    noWriteHint: string;
    analyzingBtn: string;
    generateBtn: string;
    generateByokBtn: string;
    step2Title: string;
    badgeLiveByok: string;
    badgeLive: string;
    badgeSandbox: string;
    tokensSuffix: string;
    assumptionsTitle: string;
    noAssumptions: string;
    risksTitle: string;
    noRisks: string;
    clientProfileTitle: string;
    clientProfileDescWorkspace: string;
    clientProfileDescDemo: string;
    clientTargetLabel: string;
    createNewClientOption: string;
    existingClientLinkedNotice: string;
    clientName: string;
    company: string;
    email: string;
    phone: string;
    projectScopeTitle: string;
    projectScopeDesc: string;
    projectName: string;
    estimatedValue: string;
    initialStatus: string;
    startDate: string;
    dueDate: string;
    deliverableTasksTitle: string;
    deliverableTasksDesc: string;
    addTask: string;
    taskPrefix: string;
    taskTitlePlaceholder: string;
    priorityLabel: string;
    discardDraft: string;
    creatingBtn: string;
    approveDemoBtn: string;
    approveWorkspaceBtn: string;
    sampleBriefsAria: string;
    proposalReviewAria: string;
    removeTaskPrefix: string;
    analyzeRetryError: string;
    analyzeConfigError: string;
    reviewFieldsError: string;
  };
};

export const MESSAGES: Record<Locale, AppMessages> = {
  en: {
    common: {
      signIn: "Sign in",
      signOut: "Sign out",
      createAccount: "Create account",
      tryLiveDemo: "Try live demo",
      switchLanguageLabel: "Switch language to Simplified Chinese",
      switchButtonText: "中文",
      cancel: "Cancel",
      edit: "Edit",
      delete: "Delete",
      deleting: "Deleting…",
      saving: "Saving…",
      creating: "Creating…",
      saveChanges: "Save changes",
      all: "All",
      notProvided: "Not provided",
      skipToMain: "Skip to main content",
      mainNavLabel: "Main",
      somethingWentWrong: "Something went wrong",
      pleaseNote: "Please note",
      tryAgain: "Try again",
      backToDashboard: "Back to dashboard",
      tbd: "TBD",
      unlimited: "Unlimited",
      noPlanCap: "No plan cap",
      perMonthShort: "/mo",
      perMonthLong: "/ month",
      duePrefix: "Due",
      overduePrefix: "Overdue ·",
    },
    nav: {
      workspaceGroup: "Workspace",
      organizationGroup: "Organization",
      dashboard: "Dashboard",
      aiIntake: "AI Intake",
      outreach: "Lead Outreach",
      clients: "Clients",
      projects: "Projects",
      tasks: "Tasks",
      team: "Team & Roles",
      billing: "Billing & Plans",
      settings: "Settings",
    },
    projectStatus: {
      planning: "Planning",
      in_progress: "In progress",
      on_hold: "On hold",
      completed: "Completed",
      cancelled: "Cancelled",
    },
    taskStatus: {
      todo: "To do",
      in_progress: "In progress",
      done: "Done",
    },
    taskPriority: {
      low: "Low",
      medium: "Medium",
      high: "High",
    },
    teamRole: {
      owner: "Owner",
      admin: "Admin",
      member: "Member",
      viewer: "Viewer",
    },
    subscriptionStatus: {
      active: "Active",
      trialing: "Trialing",
      past_due: "Past due",
      canceled: "Canceled",
    },
    permissions: {
      title: "Role permissions matrix",
      description: "Role-Based Access Control (RBAC) enforced on both the UI and Server Actions.",
      capabilityHeader: "Capability",
      allowedSuffix: "allowed",
      deniedSuffix: "denied",
      capabilities: {
        "clients:write": "Create & edit clients",
        "clients:delete": "Delete clients",
        "projects:write": "Create & edit projects",
        "projects:delete": "Delete projects",
        "tasks:write": "Create, edit & toggle tasks",
        "tasks:delete": "Delete tasks",
        "team:manage": "Invite members & change roles",
        "billing:manage": "Manage Stripe plan & billing",
      },
    },
    plans: {
      free: {
        name: "Free",
        tagline: "For solo freelancers testing their workflow.",
        features: [
          "Up to 3 active clients",
          "Up to 3 projects with task progress",
          "1 seat (Workspace Owner)",
          "Dashboard revenue & deadline tracking",
        ],
      },
      pro: {
        name: "Pro",
        tagline: "For independent consultants & growing studios.",
        features: [
          "Unlimited clients & projects",
          "Up to 5 team members with RBAC roles",
          "Stripe-managed billing & invoices",
          "Full revenue pipeline & deadline analytics",
        ],
      },
      agency: {
        name: "Agency",
        tagline: "For multi-person agencies managing dozens of accounts.",
        features: [
          "Everything in Pro",
          "Unlimited team seats (Owner / Admin / Member / Viewer)",
          "Dedicated Stripe Customer Portal",
          "Audit-ready Row Level Security isolation",
        ],
      },
    },
    auth: {
      layoutSubtitle: "Lightweight CRM and project management for freelancers and small agencies",
      loginMetaTitle: "Sign in | ClientFlow",
      loginTitle: "Sign in",
      loginDescription: "Use the email address and password you registered with.",
      authUnavailableTitle: "Authentication is not available",
      confirmationFailedTitle: "Confirmation failed",
      justExploring: "Just exploring?",
      tryInteractiveDemo: "Try the interactive demo",
      needAccount: "Need an account?",
      createOne: "Create one",
      emailLabel: "Email",
      passwordLabel: "Password",
      signingInBtn: "Signing in…",
      registerMetaTitle: "Create account | ClientFlow",
      registerTitle: "Create your account",
      registerDescription: "Start tracking your clients, projects and tasks in one place.",
      nameOptionalLabel: "Name (optional)",
      passwordHintPrefix: "At least",
      passwordHintSuffix: "characters, including a letter and a number.",
      creatingAccountBtn: "Creating account…",
      alreadyHaveAccount: "Already have an account?",
    },
    errors: {
      title: "Something went wrong",
      description: "An unexpected error interrupted this page. Your saved data is safe.",
      tryAgain: "Try again",
      backToDashboard: "Back to dashboard",
    },
    dashboard: {
      metaTitle: "Dashboard | ClientFlow",
      title: "Dashboard",
      subtitle: "Revenue, active work and upcoming deadlines across your account.",
      loadingLabel: "Loading dashboard",
      newClient: "New client",
      newProject: "New project",
      unavailableTitle: "Dashboard is unavailable",
      metricsLabel: "Key metrics",
      completedRevenue: "Completed revenue",
      pipelinePrefix: "Pipeline:",
      totalClients: "Total clients",
      allActiveClientsHint: "All active client records",
      activeProjects: "Active projects",
      activeProjectsHint: "Planning, in progress & on hold",
      openTasks: "Open tasks",
      openTasksHint: "To do & in progress",
      recentProjects: "Recent projects",
      viewAll: "View all",
      recentProjectsDesc: "Most recently updated client projects and progress.",
      emptyProjects:
        "No projects yet. Create a client and add your first project to see progress and revenue here.",
      recentProjectsAria: "Recent projects",
      noTasks: "No tasks",
      doneSuffix: "done",
      upcomingDeadlines: "Upcoming deadlines",
      viewTasks: "View tasks",
      upcomingDeadlinesDesc: "Open projects and tasks ordered by due date.",
      emptyDeadlines:
        "No upcoming deadlines. Add due dates to active projects or open tasks to track them here.",
      upcomingDeadlinesAria: "Upcoming deadlines",
      kindProject: "Project",
      kindTask: "Task",
    },
    clients: {
      metaTitle: "Clients | ClientFlow",
      detailMetaTitle: "Client | ClientFlow",
      newMetaTitle: "New client | ClientFlow",
      editMetaTitle: "Edit client | ClientFlow",
      title: "Clients",
      subtitle: "The people and companies you work with.",
      loadingLabel: "Loading clients",
      newClient: "New client",
      unavailableTitle: "Clients are unavailable",
      singleUnavailableTitle: "This client is unavailable",
      projectsUnavailableTitle: "Projects are unavailable",
      backToClients: "Back to clients",
      backToClient: "Back to client",
      editClient: "Edit client",
      newTitle: "New client",
      newSubtitle: "Add a person or a company you work with.",
      editTitle: "Edit client",
      detailsCardTitle: "Client details",
      detailsCardDesc: "Only the name is required.",
      createSubmit: "Create client",
      editSubmit: "Save changes",
      infoTitle: "Client information",
      infoDesc: "Contact details recorded for this client.",
      emailLabel: "Email",
      phoneLabel: "Phone",
      companyLabel: "Company",
      addedLabel: "Added",
      updatedLabel: "Last updated",
      notesTitle: "Notes",
      noNotes: "No notes yet.",
      projectsTitle: "Projects",
      projectsDescPrefix: "Projects associated with ",
      projectsDescSuffix: ".",
      newProject: "New project",
      fallbackName: "Client",
      notFoundTitle: "Client not found",
      notFoundDesc:
        "That client could not be found. It may have been deleted, or the link may be incorrect.",
      notFoundCardTitle: "What now?",
      notFoundCardDesc: "Head back to the list to pick a client that does exist.",
      listAriaLabel: "Clients",
      emptyTitle: "No clients yet",
      emptyDesc:
        "Add the people and companies you work with. Projects and tasks can be attached to a client later.",
      emptyCta: "Add your first client",
      formNameLabel: "Client name",
      formCompanyLabel: "Company",
      formEmailLabel: "Email",
      formPhoneLabel: "Phone",
      formNotesLabel: "Notes",
      formNotesHintPrefix: "Optional. Anything worth remembering, up to",
      formNotesHintSuffix: "characters.",
      deleteBtn: "Delete client",
      deleteConfirmPrefix: "Delete ",
      deleteConfirmSuffix: "? This removes the client and cannot be undone.",
      deleteYesPrefix: "Yes, delete ",
    },
    projects: {
      metaTitle: "Projects | ClientFlow",
      detailMetaTitle: "Project | ClientFlow",
      newMetaTitle: "New project | ClientFlow",
      editMetaTitle: "Edit project | ClientFlow",
      title: "Projects",
      subtitle: "Client engagements, timelines, status and agreed project value.",
      loadingLabel: "Loading projects",
      newProject: "New project",
      statusFilterAria: "Filter projects by status",
      unavailableTitle: "Projects are unavailable",
      singleUnavailableTitle: "This project is unavailable",
      clientsUnavailableTitle: "Clients are unavailable",
      tasksUnavailableTitle: "Tasks are unavailable",
      backToProjects: "Back to projects",
      backToPrefix: "Back to ",
      newTitle: "New project",
      newSubtitle:
        "Create a project for one of your clients to track scope, value, and task progress.",
      addClientFirstTitle: "Add a client first",
      addClientFirstDesc:
        "Every project belongs to a client. Create your first client, then come back to add a project.",
      addFirstClientBtn: "Add your first client",
      detailsCardTitle: "Project details",
      detailsCardDescNew:
        "Project name, client and status are required. Dates, value and description can be updated at any time.",
      detailsCardDescEdit: "Changes are saved to your account immediately.",
      createSubmit: "Create project",
      editSubmit: "Save changes",
      editTitlePrefix: "Edit ",
      editSubtitle: "Update the project status, client, timeline, value or description.",
      clientPrefix: "Client:",
      viewClient: "View client",
      editProject: "Edit project",
      infoTitle: "Project information",
      infoDesc: "Scope, schedule and agreed value for this project.",
      clientLabel: "Client",
      statusLabel: "Status",
      valueLabel: "Value",
      startDateLabel: "Start date",
      dueDateLabel: "Due date",
      createdLabel: "Created",
      updatedLabel: "Last updated",
      descriptionTitle: "Description",
      noDescription: "No description yet.",
      tasksTitle: "Tasks",
      tasksDesc: "Action items contributing to this project's completion progress.",
      newTask: "New task",
      fallbackTitle: "Project",
      notFoundTitle: "Project not found",
      notFoundDesc: "That project does not exist or is not part of your account.",
      listAriaLabel: "Projects",
      emptyFilteredPrefix: "No ",
      emptyFilteredSuffix: " projects",
      emptyFilteredDesc:
        "No projects currently match this status filter. Clear the filter or create a new project.",
      showAllBtn: "Show all projects",
      emptyTitle: "No projects yet",
      emptyDesc: "Track deliverables, timelines, status and agreed value for each client project.",
      emptyCta: "Add your first project",
      progressTitle: "Project progress",
      progressEmpty: "No tasks yet — add tasks to track completion.",
      progressCompletedOfPrefix: "",
      progressCompletedOfMiddle: " of ",
      progressCompletedOfSuffix: " tasks completed",
      formNameLabel: "Project name",
      formClientLabel: "Client",
      formSelectClientOption: "Select a client…",
      formStatusLabel: "Status",
      formValueLabel: "Value (USD)",
      formStartDateLabel: "Start date",
      formDueDateLabel: "Due date",
      formDescLabel: "Description",
      formDescHintPrefix: "Optional. Scope, deliverables or milestones, up to",
      formDescHintSuffix: "characters.",
      deleteBtn: "Delete project",
      deleteConfirmPrefix: "Delete ",
      deleteConfirmSuffix: "? This removes the project and cannot be undone.",
      deleteYesPrefix: "Yes, delete ",
    },
    tasks: {
      metaTitle: "Tasks | ClientFlow",
      newMetaTitle: "New task | ClientFlow",
      editMetaTitle: "Edit task | ClientFlow",
      title: "Tasks",
      subtitle: "Track action items across all of your projects and update completion status.",
      loadingLabel: "Loading tasks",
      newTask: "New task",
      statusFilterAria: "Filter tasks by status",
      priorityFilterAria: "Filter tasks by priority",
      statusFilterLabel: "Status:",
      priorityFilterLabel: "Priority:",
      unavailableTitle: "Tasks are unavailable",
      projectsUnavailableTitle: "Projects are unavailable",
      singleUnavailableTitle: "This task is unavailable",
      backToTasks: "Back to tasks",
      backToProject: "Back to project",
      backToPrefix: "Back to ",
      newTitle: "New task",
      newSubtitle: "Add a task to one of your projects to track completion progress.",
      addProjectFirstTitle: "Add a project first",
      addProjectFirstDesc:
        "Every task belongs to a project. Create a project first, then add tasks to it.",
      addFirstProjectBtn: "Add your first project",
      detailsCardTitle: "Task details",
      detailsCardDescNew:
        "Title, project, status and priority are required. Due date and description are optional.",
      detailsCardDescEdit: "Changes are saved immediately.",
      createSubmit: "Create task",
      editSubmit: "Save changes",
      editTitle: "Edit task",
      editSubtitle: "Update the task details, status, priority or due date.",
      fallbackProjectName: "project",
      notFoundTitle: "Task not found",
      notFoundDesc: "That task does not exist or is not part of your account.",
      listAriaLabel: "Tasks",
      markDone: "Mark done",
      reopen: "Reopen",
      emptyFilteredTitle: "No matching tasks",
      emptyFilteredPrefix: "No ",
      emptyFilteredSuffix: " tasks were found. Clear the filter or add a new task.",
      emptyFilteredPrioritySuffix: " priority",
      showAllBtn: "Show all tasks",
      emptyTitle: "No tasks yet",
      emptyDesc: "Break projects into actionable tasks to track deadlines and completion progress.",
      emptyCta: "Add your first task",
      formTitleLabel: "Task title",
      formProjectLabel: "Project",
      formSelectProjectOption: "Select a project…",
      formStatusLabel: "Status",
      formPriorityLabel: "Priority",
      formDueDateLabel: "Due date",
      formDescLabel: "Description",
      formDescHintPrefix: "Optional. Notes or acceptance criteria, up to",
      formDescHintSuffix: "characters.",
      deleteBtn: "Delete task",
      deleteConfirmPrefix: "Delete ",
      deleteConfirmSuffix: "? This removes the task and cannot be undone.",
      deleteYesPrefix: "Yes, delete ",
    },
    team: {
      metaTitle: "Team & Roles | ClientFlow",
      title: "Team & Roles",
      subtitle:
        "Manage workspace seats and Role-Based Access Control (Owner, Admin, Member, Viewer).",
      loadingLabel: "Loading team and roles",
      migrationPendingTitle: "Team database migration pending",
      migrationPendingMessage:
        "Apply the latest SQL migration (20261202000000_add_billing_and_team_rbac.sql) in Supabase to persist invited team members.",
      inviteCardTitle: "Invite a teammate",
      seatsUnlimitedSuffix: " active seats (unlimited)",
      seatsUsedMiddle: " of ",
      seatsUsedSuffix: " seat(s) used",
      membersCountPrefix: "Workspace members (",
      membersCountSuffix: ")",
      seatLimitFallback:
        "Your current plan has reached its team seat limit. Upgrade in Billing & Plans to invite teammates.",
      upgradePlanBtn: "Upgrade plan",
      emailLabel: "Email",
      emailPlaceholder: "teammate@agency.com",
      nameOptionalLabel: "Name (optional)",
      namePlaceholder: "Alex Morgan",
      roleLabel: "Role",
      sendingInviteBtn: "Sending invite…",
      inviteMemberBtn: "Invite member",
      rosterAriaLabel: "Team members",
      pendingInviteBadge: "Pending invite",
      workspaceOwnerLabel: "Workspace owner",
      roleForPrefix: "Role for ",
      saveRoleBtn: "Save role",
      removeBtn: "Remove",
    },
    billing: {
      metaTitle: "Billing & Plans | ClientFlow",
      title: "Billing & Plans",
      subtitle: "Manage your subscription tier, plan usage quotas and Stripe invoice history.",
      loadingLabel: "Loading billing and plans",
      checkoutSuccessTitle: "Subscription checkout completed",
      checkoutSuccessDesc:
        "Thank you! Your Stripe payment succeeded and your plan entitlements sync automatically via verified webhook.",
      checkoutCanceledTitle: "Checkout canceled",
      checkoutCanceledDesc:
        "No changes were made to your subscription. You can upgrade anytime below.",
      currentPlanPrefix: "Current plan: ",
      statusPrefix: "Status: ",
      renewsPrefix: " · Renews ",
      clientsMeter: "Clients",
      projectsMeter: "Projects",
      seatsMeter: "Team seats",
      invoiceHistoryTitle: "Invoice history",
      invoiceHistoryDescPrefix: "Invoices synced automatically from Stripe ",
      invoiceHistoryDescSuffix: " webhooks.",
      emptyInvoices:
        "No paid invoices yet. Invoices will appear here automatically once a Stripe subscription payment completes.",
      colDate: "Date",
      colAmount: "Amount",
      colStatus: "Status",
      colReceipt: "Receipt",
      viewInvoice: "View invoice",
      invoiceStatusPaid: "paid",
      actionUnavailableTitle: "Billing action unavailable",
      checkoutStartError: "Unable to start Stripe Checkout.",
      checkoutNetworkError: "Network error while contacting Stripe Checkout. Please try again.",
      portalOpenError: "Unable to open Stripe Customer Portal.",
      portalNetworkError: "Network error while opening Customer Portal. Please try again.",
      stripeReadyTitle: "Stripe Test Mode ready to connect",
      stripeReadyDescPart1:
        "Checkout, Customer Portal and signed Webhook endpoints are implemented. Add ",
      stripeReadyDescPart2: " to ",
      stripeReadyDescPart3: " to test live Stripe card payments.",
      stripeTestActiveTitle: "Stripe Test Mode active",
      stripeTestActiveDesc: "Running against Stripe Test Mode. No real charges will be made.",
      currentPlanBadge: "Current plan",
      popularBadge: "Popular",
      activeOnFreeBtn: "Active on Free",
      includedBaselineBtn: "Included baseline",
      openingPortalBtn: "Opening portal…",
      managePortalBtn: "Manage in Stripe Portal",
      redirectingStripeBtn: "Redirecting to Stripe…",
      upgradeToPrefix: "Upgrade to ",
      openPortalBtn: "Open Stripe Customer Portal",
    },
    settings: {
      metaTitle: "Settings | ClientFlow",
      title: "Settings",
      subtitle: "Your account details.",
      profileTitle: "Profile",
      profileDesc: "The email address is managed by Supabase Auth and cannot be changed here.",
      emailLabel: "Email",
      unavailableTitle: "Profile is unavailable",
      displayNameLabel: "Display name",
    },
    home: {
      eyebrow: "ClientFlow V1.5 · AI-Assisted CRM",
      subtitle:
        "A lightweight CRM and project management platform for freelancers and small agencies: turn raw client briefs into structured projects, tasks, and live revenue analytics.",
      cardTitle: "Everything you need from client to dashboard",
      cardDescription:
        "User → Client → Project → Task → Dashboard, isolated per account in PostgreSQL.",
      highlights: [
        "AI Brief-to-Project Intake: convert unstructured client emails into clients, projects, tasks & scope risks",
        "Client directory with contact details, notes and linked project history",
        "Project management with status tracking, budgets, timelines and foreign-key safety",
        "Task management with priorities, quick status toggles and automatic project progress",
        "Dashboard analytics for completed revenue, pipeline value and upcoming deadlines",
        "Row Level Security with owner-only policies on every table and server-verified sessions",
      ],
    },
    demo: {
      bannerTitle: "Interactive demo mode",
      bannerBody:
        "explore sample data & AI project intake safely in your browser. Changes reset on reload.",
      resetSampleData: "Reset sample data",
      dashboardTitle: "Dashboard",
      dashboardSubtitle:
        "Live revenue metrics, project progress and upcoming deadlines from sample data.",
      tryAiBriefIntake: "Try AI Brief Intake",
      intakeAddedTitle: "AI intake added to demo workspace",
      completedRevenue: "Completed revenue",
      pipelinePrefix: "Pipeline:",
      totalClients: "Total clients",
      sampleAgencyRoster: "Sample agency roster",
      activeProjects: "Active projects",
      activeProjectsHint: "Planning, in progress & on hold",
      openTasks: "Open tasks",
      openTasksHint: "Toggle tasks in the Tasks tab to watch this update",
      recentProjects: "Recent projects",
      recentProjectsDesc: "Progress updates automatically from task status.",
      noTasks: "No tasks",
      doneSuffix: "done",
      upcomingDeadlines: "Upcoming deadlines",
      upcomingDeadlinesDesc: "Open projects and tasks ordered by due date.",
      kindProject: "Project",
      kindTask: "Task",
      overduePrefix: "Overdue ·",
      duePrefix: "Due",
      clientsTitle: "Clients",
      clientsSubtitle: "Sample client directory.",
      projectsTitle: "Projects",
      projectsSubtitle: "Sample projects with live progress calculated from demo tasks.",
      tasksTitle: "Tasks",
      tasksSubtitle:
        'Click "Mark done" or "Reopen" to see live progress and dashboard counts recalculate.',
      markDone: "Mark done",
      reopen: "Reopen",
      percentDoneSuffix: "done",
      roleSwitcherAria: "Demo role switcher",
      planSwitcherAria: "Demo plan switcher",
      sectionsAria: "Demo sections",
      mobileSectionAria: "Demo section mobile",
      sectionSrLabel: "Section",
      keyMetricsAria: "Key metrics",
      demoTasksAria: "Demo tasks",
      demoTeamMembersAria: "Demo team members",
      viewerReadOnlyTitle: "Viewer role is read-only",
      analyzeErrorFallback: "Could not analyze this brief.",
      seatsUnlimitedSuffix: " seats (Unlimited)",
      seatsUsedMiddle: " of ",
      seatsUsedSuffix: " seats used",
      inviteEmailLabel: "Email",
      inviteNameLabel: "Name",
      inviteRoleLabel: "Role",
      statusActiveCycle: "Status: Active · Next billing cycle 2026-12-01",
      currentPlanBadge: "Current plan",
      activeOnPrefix: "Active on ",
      switchToPrefix: "Switch to ",
      invoiceHistoryTitle: "Invoice history",
      invoiceHistoryDescPrefix: "Sample Stripe invoices (production syncs via signed ",
      invoiceHistoryDescSuffix: " with idempotency ledger).",
      colDate: "Date",
      colDescription: "Description",
      colAmount: "Amount",
      colStatus: "Status",
      simulatedPlanSuffix: " Plan (Monthly · Simulated Checkout)",
    },
    ai: {
      badgeIntake: "AI Brief-to-Project Intake",
      badgeTrust: "Zod-validated · Human-in-the-loop · BYOK ready",
      pageTitle: "AI Project Intake",
      pageSubtitle:
        "Paste any unstructured client email, inquiry, or meeting note. ClientFlow extracts a structured client record, project estimate, prioritized tasks, and scope risks for your review before saving.",
      errorTitle: "Unable to complete intake",
      step1Title: "1. Paste Client Brief",
      step1Desc: "Choose a sample inquiry or paste your own text (English or Chinese).",
      briefLabel: "Client brief / email / meeting notes",
      briefPlaceholder: "Paste a client email, RFP summary, or discovery call notes...",
      byokTitleOptional: "Use your own API key (BYOK · Optional)",
      byokActivePrefix: "BYOK active",
      byokSandboxHint: "Leave empty to run the free Sandbox Parser",
      clearKey: "Clear key",
      configureKey: "Configure API key",
      hideKeySettings: "Hide key settings",
      providerPreset: "Provider preset",
      yourApiKey: "Your API key",
      baseUrlLabel: "API Base URL (HTTPS)",
      modelLabel: "Model",
      securityNotice:
        "Your key stays strictly in this browser tab's memory (never saved to localStorage, cookies, or database) and is forwarded over HTTPS solely for this request without server logging. Refreshing the page clears it immediately.",
      noWriteHint:
        "Nothing is written to your workspace until you review and approve the proposal below.",
      analyzingBtn: "Analyzing brief...",
      generateBtn: "Generate Structured Plan",
      generateByokBtn: "Generate with Your API Key",
      step2Title: "2. Review & Edit Structured Proposal",
      badgeLiveByok: "Live LLM (BYOK)",
      badgeLive: "Live LLM",
      badgeSandbox: "Sandbox Parser",
      tokensSuffix: "tokens",
      assumptionsTitle: "Scope Assumptions",
      noAssumptions: "No extra assumptions flagged.",
      risksTitle: "Commercial & Delivery Risks",
      noRisks: "No major commercial risks detected.",
      clientProfileTitle: "Client Profile",
      clientProfileDescWorkspace: "Attach to an existing client or create a new client record.",
      clientProfileDescDemo: "Verify extracted client contact fields before saving.",
      clientTargetLabel: "Client target",
      createNewClientOption: "Create new client from proposal",
      existingClientLinkedNotice:
        "The new project and tasks will be linked to the selected existing client.",
      clientName: "Client name",
      company: "Company",
      email: "Email",
      phone: "Phone",
      projectScopeTitle: "Project Scope & Estimate",
      projectScopeDesc: "Adjust budget, status, or delivery dates as needed.",
      projectName: "Project name",
      estimatedValue: "Estimated value (USD)",
      initialStatus: "Initial status",
      startDate: "Start date",
      dueDate: "Due date",
      deliverableTasksTitle: "Deliverable Tasks",
      deliverableTasksDesc: "Edit, prioritize, add, or remove tasks before approving creation.",
      addTask: "Add task",
      taskPrefix: "Task",
      taskTitlePlaceholder: "Deliverable title",
      priorityLabel: "Priority",
      discardDraft: "Discard draft",
      creatingBtn: "Creating records...",
      approveDemoBtn: "Approve & Add to Demo Workspace",
      approveWorkspaceBtn: "Approve & Create in Workspace",
      sampleBriefsAria: "Sample client briefs",
      proposalReviewAria: "AI intake proposal review",
      removeTaskPrefix: "Remove task ",
      analyzeRetryError: "Could not analyze this brief right now. Please try again.",
      analyzeConfigError: "Check your API key, HTTPS base URL, and model name.",
      reviewFieldsError: "Please review the highlighted fields before saving.",
    },
  },
  zh: {
    common: {
      signIn: "登录",
      signOut: "退出登录",
      createAccount: "注册账号",
      tryLiveDemo: "在线体验 Demo",
      switchLanguageLabel: "Switch language to English",
      switchButtonText: "EN",
      cancel: "取消",
      edit: "编辑",
      delete: "删除",
      deleting: "正在删除…",
      saving: "正在保存…",
      creating: "正在创建…",
      saveChanges: "保存更改",
      all: "全部",
      notProvided: "未填写",
      skipToMain: "跳转到正文内容",
      mainNavLabel: "主导航",
      somethingWentWrong: "出错了",
      pleaseNote: "提示",
      tryAgain: "重试",
      backToDashboard: "返回仪表盘",
      tbd: "待定",
      unlimited: "无限制",
      noPlanCap: "无配额上限",
      perMonthShort: "/月",
      perMonthLong: "/ 月",
      duePrefix: "截止",
      overduePrefix: "已逾期 ·",
    },
    nav: {
      workspaceGroup: "工作空间",
      organizationGroup: "组织与计费",
      dashboard: "仪表盘",
      aiIntake: "AI 需求立项",
      outreach: "外联拓客",
      clients: "客户",
      projects: "项目",
      tasks: "任务",
      team: "团队与权限",
      billing: "订阅与账单",
      settings: "设置",
    },
    projectStatus: {
      planning: "规划中",
      in_progress: "进行中",
      on_hold: "已暂停",
      completed: "已完成",
      cancelled: "已取消",
    },
    taskStatus: {
      todo: "待办",
      in_progress: "进行中",
      done: "已完成",
    },
    taskPriority: {
      low: "低",
      medium: "中",
      high: "高",
    },
    teamRole: {
      owner: "所有者",
      admin: "管理员",
      member: "成员",
      viewer: "只读访客",
    },
    subscriptionStatus: {
      active: "生效中",
      trialing: "试用中",
      past_due: "已逾期",
      canceled: "已取消",
    },
    permissions: {
      title: "角色权限对照表",
      description: "界面交互与服务端 Server Actions 均严格执行基于角色的访问控制（RBAC）。",
      capabilityHeader: "功能权限",
      allowedSuffix: "允许",
      deniedSuffix: "禁止",
      capabilities: {
        "clients:write": "创建与编辑客户",
        "clients:delete": "删除客户",
        "projects:write": "创建与编辑项目",
        "projects:delete": "删除项目",
        "tasks:write": "创建、编辑与切换任务状态",
        "tasks:delete": "删除任务",
        "team:manage": "邀请成员与变更角色",
        "billing:manage": "管理 Stripe 订阅与账单",
      },
    },
    plans: {
      free: {
        name: "Free 免费版",
        tagline: "适合个人自由职业者体验完整工作流。",
        features: [
          "最多 3 个活跃客户",
          "最多 3 个带任务进度的项目",
          "1 个席位（工作空间所有者）",
          "仪表盘营收与截止日期跟踪",
        ],
      },
      pro: {
        name: "Pro 专业版",
        tagline: "适合独立顾问与成长型工作室。",
        features: [
          "无限客户与无限项目",
          "最多 5 名团队成员并支持 RBAC 角色权限",
          "Stripe 托管订阅计费与自动发票",
          "完整营收管线与临期提醒分析",
        ],
      },
      agency: {
        name: "Agency 团队版",
        tagline: "适合管理大量客户账号的多人设计/开发机构。",
        features: [
          "包含 Pro 专业版全部能力",
          "无限团队席位（所有者 / 管理员 / 成员 / 只读访客）",
          "专属 Stripe 客户账单门户",
          "满足审计级要求的 PostgreSQL 行级安全隔离",
        ],
      },
    },
    auth: {
      layoutSubtitle: "面向自由职业者与小型工作室的轻量 CRM 与项目管理平台",
      loginMetaTitle: "登录 | ClientFlow",
      loginTitle: "登录账号",
      loginDescription: "请输入您注册时使用的邮箱和密码。",
      authUnavailableTitle: "身份认证暂不可用",
      confirmationFailedTitle: "邮箱验证失败",
      justExploring: "先随便看看？",
      tryInteractiveDemo: "进入交互式演示",
      needAccount: "还没有账号？",
      createOne: "立即注册",
      emailLabel: "邮箱",
      passwordLabel: "密码",
      signingInBtn: "正在登录…",
      registerMetaTitle: "注册账号 | ClientFlow",
      registerTitle: "创建您的账号",
      registerDescription: "在一个工作空间中统一管理客户、项目与交付任务。",
      nameOptionalLabel: "姓名（可选）",
      passwordHintPrefix: "至少",
      passwordHintSuffix: "位字符，需同时包含字母和数字。",
      creatingAccountBtn: "正在创建账号…",
      alreadyHaveAccount: "已有账号？",
    },
    errors: {
      title: "页面加载出错",
      description: "遇到未预期的错误，当前页面渲染已中断。您已保存的数据安全无虞。",
      tryAgain: "重试",
      backToDashboard: "返回仪表盘",
    },
    dashboard: {
      metaTitle: "仪表盘 | ClientFlow",
      title: "仪表盘",
      subtitle: "实时掌握账号下的已确认营收、在途项目与近期截止提醒。",
      loadingLabel: "正在加载仪表盘",
      newClient: "新建客户",
      newProject: "新建项目",
      unavailableTitle: "仪表盘暂不可用",
      metricsLabel: "核心指标",
      completedRevenue: "已确认营收",
      pipelinePrefix: "在途管线：",
      totalClients: "客户总数",
      allActiveClientsHint: "全部活跃客户档案",
      activeProjects: "活跃项目",
      activeProjectsHint: "包含规划中、进行中与暂停",
      openTasks: "待完成任务",
      openTasksHint: "待办与进行中",
      recentProjects: "近期项目",
      viewAll: "查看全部",
      recentProjectsDesc: "按最近更新排序的客户项目与交付进度。",
      emptyProjects: "暂无项目。请先创建客户并添加第一个项目，即可在此查看进度与营收。",
      recentProjectsAria: "近期项目",
      noTasks: "暂无任务",
      doneSuffix: "已完成",
      upcomingDeadlines: "近期截止提醒",
      viewTasks: "查看任务",
      upcomingDeadlinesDesc: "按截止日期排序的未完成项目与任务。",
      emptyDeadlines: "暂无近期截止项。为活跃项目或待办任务设置截止日期后将在此提醒。",
      upcomingDeadlinesAria: "近期截止提醒",
      kindProject: "项目",
      kindTask: "任务",
    },
    clients: {
      metaTitle: "客户管理 | ClientFlow",
      detailMetaTitle: "客户详情 | ClientFlow",
      newMetaTitle: "新建客户 | ClientFlow",
      editMetaTitle: "编辑客户 | ClientFlow",
      title: "客户管理",
      subtitle: "管理您合作的个人客户与企业联系人档案。",
      loadingLabel: "正在加载客户列表",
      newClient: "新建客户",
      unavailableTitle: "客户列表暂不可用",
      singleUnavailableTitle: "该客户暂不可用",
      projectsUnavailableTitle: "项目列表暂不可用",
      backToClients: "返回客户列表",
      backToClient: "返回客户详情",
      editClient: "编辑客户",
      newTitle: "新建客户",
      newSubtitle: "添加一位新客户或合作公司。",
      editTitle: "编辑客户",
      detailsCardTitle: "客户资料",
      detailsCardDesc: "仅客户姓名为必填项，其余联系信息可按需补充。",
      createSubmit: "创建客户",
      editSubmit: "保存更改",
      infoTitle: "客户联系信息",
      infoDesc: "当前客户已记录的联络方式与时间信息。",
      emailLabel: "邮箱",
      phoneLabel: "联系电话",
      companyLabel: "公司 / 团队",
      addedLabel: "创建时间",
      updatedLabel: "最近更新",
      notesTitle: "备注",
      noNotes: "暂无备注。",
      projectsTitle: "关联项目",
      projectsDescPrefix: "归属于 ",
      projectsDescSuffix: " 的全部项目。",
      newProject: "新建项目",
      fallbackName: "客户",
      notFoundTitle: "未找到该客户",
      notFoundDesc: "未能找到该客户记录。它可能已被删除，或访问链接有误。",
      notFoundCardTitle: "接下来？",
      notFoundCardDesc: "返回客户列表选择其他已有客户，或新建客户。",
      listAriaLabel: "客户列表",
      emptyTitle: "暂无客户",
      emptyDesc: "添加您合作的个人或公司客户，后续即可为客户关联项目与任务。",
      emptyCta: "添加第一位客户",
      formNameLabel: "客户姓名",
      formCompanyLabel: "公司 / 团队",
      formEmailLabel: "邮箱",
      formPhoneLabel: "联系电话",
      formNotesLabel: "备注",
      formNotesHintPrefix: "可选。记录任何需要跟进的事项，最多",
      formNotesHintSuffix: "个字符。",
      deleteBtn: "删除客户",
      deleteConfirmPrefix: "确认删除 ",
      deleteConfirmSuffix: " 吗？此操作将移除该客户且不可撤销。",
      deleteYesPrefix: "确认删除 ",
    },
    projects: {
      metaTitle: "项目管理 | ClientFlow",
      detailMetaTitle: "项目详情 | ClientFlow",
      newMetaTitle: "新建项目 | ClientFlow",
      editMetaTitle: "编辑项目 | ClientFlow",
      title: "项目管理",
      subtitle: "集中跟踪客户项目的排期、状态流转与合同金额。",
      loadingLabel: "正在加载项目列表",
      newProject: "新建项目",
      statusFilterAria: "按状态筛选项目",
      unavailableTitle: "项目列表暂不可用",
      singleUnavailableTitle: "该项目暂不可用",
      clientsUnavailableTitle: "客户列表暂不可用",
      tasksUnavailableTitle: "任务列表暂不可用",
      backToProjects: "返回项目列表",
      backToPrefix: "返回 ",
      newTitle: "新建项目",
      newSubtitle: "为客户创建新项目，统一管理范围、报价、排期与任务进度。",
      addClientFirstTitle: "请先添加客户",
      addClientFirstDesc: "每个项目都必须归属于一位客户。请先创建第一位客户，然后再来新建项目。",
      addFirstClientBtn: "添加第一位客户",
      detailsCardTitle: "项目详情",
      detailsCardDescNew: "项目名称、所属客户与状态为必填项，日期、金额与描述可随时调整。",
      detailsCardDescEdit: "修改后将立即保存到您的账号中。",
      createSubmit: "创建项目",
      editSubmit: "保存更改",
      editTitlePrefix: "编辑 ",
      editSubtitle: "更新项目状态、所属客户、排期、合同金额或项目描述。",
      clientPrefix: "所属客户：",
      viewClient: "查看客户",
      editProject: "编辑项目",
      infoTitle: "项目概览",
      infoDesc: "该项目的范围、起止日期与约定金额。",
      clientLabel: "所属客户",
      statusLabel: "当前状态",
      valueLabel: "项目金额",
      startDateLabel: "开始日期",
      dueDateLabel: "截止日期",
      createdLabel: "创建时间",
      updatedLabel: "最近更新",
      descriptionTitle: "项目描述",
      noDescription: "暂无项目描述。",
      tasksTitle: "交付任务",
      tasksDesc: "推进项目完成进度的具体交付事项。",
      newTask: "新建任务",
      fallbackTitle: "项目",
      notFoundTitle: "未找到该项目",
      notFoundDesc: "该项目不存在，或不属于当前账号。",
      listAriaLabel: "项目列表",
      emptyFilteredPrefix: "暂无「",
      emptyFilteredSuffix: "」状态的项目",
      emptyFilteredDesc: "当前筛选条件下没有匹配的项目。您可以清除筛选或创建一个新项目。",
      showAllBtn: "显示全部项目",
      emptyTitle: "暂无项目",
      emptyDesc: "为每位客户创建项目，跟踪交付物、时间线、状态与约定合同金额。",
      emptyCta: "添加第一个项目",
      progressTitle: "项目进度",
      progressEmpty: "暂无任务 — 添加任务即可自动跟踪完成进度。",
      progressCompletedOfPrefix: "已完成 ",
      progressCompletedOfMiddle: " / ",
      progressCompletedOfSuffix: " 项任务",
      formNameLabel: "项目名称",
      formClientLabel: "所属客户",
      formSelectClientOption: "请选择客户…",
      formStatusLabel: "项目状态",
      formValueLabel: "金额（USD）",
      formStartDateLabel: "开始日期",
      formDueDateLabel: "截止日期",
      formDescLabel: "项目描述",
      formDescHintPrefix: "可选。填写项目范围、交付物或里程碑，最多",
      formDescHintSuffix: "个字符。",
      deleteBtn: "删除项目",
      deleteConfirmPrefix: "确认删除 ",
      deleteConfirmSuffix: " 吗？此操作将移除该项目且不可撤销。",
      deleteYesPrefix: "确认删除 ",
    },
    tasks: {
      metaTitle: "任务管理 | ClientFlow",
      newMetaTitle: "新建任务 | ClientFlow",
      editMetaTitle: "编辑任务 | ClientFlow",
      title: "任务管理",
      subtitle: "跨项目跟踪所有待办事项并随时更新完成状态。",
      loadingLabel: "正在加载任务列表",
      newTask: "新建任务",
      statusFilterAria: "按状态筛选任务",
      priorityFilterAria: "按优先级筛选任务",
      statusFilterLabel: "状态：",
      priorityFilterLabel: "优先级：",
      unavailableTitle: "任务列表暂不可用",
      projectsUnavailableTitle: "项目列表暂不可用",
      singleUnavailableTitle: "该任务暂不可用",
      backToTasks: "返回任务列表",
      backToProject: "返回所属项目",
      backToPrefix: "返回 ",
      newTitle: "新建任务",
      newSubtitle: "向您的项目中添加交付任务，实时跟踪项目完成进度。",
      addProjectFirstTitle: "请先添加项目",
      addProjectFirstDesc: "每个任务都必须归属于一个项目。请先创建一个项目，然后再添加任务。",
      addFirstProjectBtn: "添加第一个项目",
      detailsCardTitle: "任务详情",
      detailsCardDescNew: "任务标题、所属项目、状态和优先级为必填项，截止日期与描述为可选。",
      detailsCardDescEdit: "修改后将立即保存。",
      createSubmit: "创建任务",
      editSubmit: "保存更改",
      editTitle: "编辑任务",
      editSubtitle: "更新任务详情、状态、优先级或截止日期。",
      fallbackProjectName: "项目",
      notFoundTitle: "未找到该任务",
      notFoundDesc: "该任务不存在，或不属于当前账号。",
      listAriaLabel: "任务列表",
      markDone: "标记完成",
      reopen: "重新打开",
      emptyFilteredTitle: "没有匹配的任务",
      emptyFilteredPrefix: "未找到符合条件（",
      emptyFilteredSuffix: "）的任务。您可以清除筛选或新建任务。",
      emptyFilteredPrioritySuffix: "优先级",
      showAllBtn: "显示全部任务",
      emptyTitle: "暂无任务",
      emptyDesc: "将项目拆分为可执行的交付任务，以便跟踪截止日期与完成进度。",
      emptyCta: "添加第一个任务",
      formTitleLabel: "任务标题",
      formProjectLabel: "所属项目",
      formSelectProjectOption: "请选择项目…",
      formStatusLabel: "状态",
      formPriorityLabel: "优先级",
      formDueDateLabel: "截止日期",
      formDescLabel: "任务描述",
      formDescHintPrefix: "可选。补充备注或验收标准，最多",
      formDescHintSuffix: "个字符。",
      deleteBtn: "删除任务",
      deleteConfirmPrefix: "确认删除 ",
      deleteConfirmSuffix: " 吗？此操作将移除该任务且不可撤销。",
      deleteYesPrefix: "确认删除 ",
    },
    team: {
      metaTitle: "团队与权限 | ClientFlow",
      title: "团队与权限",
      subtitle: "管理工作空间席位与基于角色的访问控制（所有者、管理员、成员、只读访客）。",
      loadingLabel: "正在加载团队与权限",
      migrationPendingTitle: "团队数据表尚未迁移",
      migrationPendingMessage:
        "请在 Supabase 中应用最新 SQL 迁移（20261202000000_add_billing_and_team_rbac.sql）以持久化团队成员数据。",
      inviteCardTitle: "邀请团队成员",
      seatsUnlimitedSuffix: " 个活跃席位（无上限）",
      seatsUsedMiddle: " / ",
      seatsUsedSuffix: " 个席位已用",
      membersCountPrefix: "工作空间成员（",
      membersCountSuffix: "）",
      seatLimitFallback: "当前套餐已达到团队席位上限，请在「订阅与账单」中升级后继续邀请。",
      upgradePlanBtn: "升级套餐",
      emailLabel: "邮箱",
      emailPlaceholder: "teammate@agency.com",
      nameOptionalLabel: "姓名（可选）",
      namePlaceholder: "例如：张伟 / Alex",
      roleLabel: "角色",
      sendingInviteBtn: "正在发送邀请…",
      inviteMemberBtn: "邀请成员",
      rosterAriaLabel: "团队成员",
      pendingInviteBadge: "待接受邀请",
      workspaceOwnerLabel: "工作空间所有者",
      roleForPrefix: "设置成员角色：",
      saveRoleBtn: "保存角色",
      removeBtn: "移除",
    },
    billing: {
      metaTitle: "订阅与账单 | ClientFlow",
      title: "订阅与账单",
      subtitle: "管理您的订阅套餐等级、配额使用情况与 Stripe 发票历史。",
      loadingLabel: "正在加载订阅与账单",
      checkoutSuccessTitle: "订阅支付已完成",
      checkoutSuccessDesc:
        "感谢订阅！您的 Stripe 支付已成功，套餐权益将通过 Webhook 验签自动同步。",
      checkoutCanceledTitle: "已取消结账",
      checkoutCanceledDesc: "您的当前订阅未做任何变更，可随时在下方选择升级。",
      currentPlanPrefix: "当前套餐：",
      statusPrefix: "状态：",
      renewsPrefix: " · 下次续费 ",
      clientsMeter: "客户数",
      projectsMeter: "项目数",
      seatsMeter: "团队席位",
      invoiceHistoryTitle: "发票历史",
      invoiceHistoryDescPrefix: "发票记录由 Stripe ",
      invoiceHistoryDescSuffix: " Webhook 自动同步。",
      emptyInvoices: "暂无已支付发票。当 Stripe 订阅完成首次扣款后，发票记录会自动同步到此处。",
      colDate: "日期",
      colAmount: "金额",
      colStatus: "状态",
      colReceipt: "票据",
      viewInvoice: "查看发票",
      invoiceStatusPaid: "已支付",
      actionUnavailableTitle: "计费操作暂不可用",
      checkoutStartError: "无法发起 Stripe Checkout 结账。",
      checkoutNetworkError: "请求 Stripe Checkout 时出现网络异常，请重试。",
      portalOpenError: "无法打开 Stripe 客户门户。",
      portalNetworkError: "打开客户门户时出现网络异常，请重试。",
      stripeReadyTitle: "Stripe 测试模式已就绪（当前为演示说明）",
      stripeReadyDescPart1: "Checkout、Customer Portal 与签名 Webhook 路由均已实现。请在 ",
      stripeReadyDescPart2: " 中配置 ",
      stripeReadyDescPart3: " 环境变量以开启真实 Stripe 测试卡支付。",
      stripeTestActiveTitle: "Stripe 测试模式运行中",
      stripeTestActiveDesc: "当前连接 Stripe Test Mode，不会产生真实资金扣款。",
      currentPlanBadge: "当前套餐",
      popularBadge: "推荐",
      activeOnFreeBtn: "当前使用免费版",
      includedBaselineBtn: "基础免费包含",
      openingPortalBtn: "正在打开门户…",
      managePortalBtn: "在 Stripe 门户管理",
      redirectingStripeBtn: "正在跳转 Stripe…",
      upgradeToPrefix: "升级至 ",
      openPortalBtn: "打开 Stripe 客户门户",
    },
    settings: {
      metaTitle: "账号设置 | ClientFlow",
      title: "账号设置",
      subtitle: "查看与管理您的个人账号信息。",
      profileTitle: "个人资料",
      profileDesc: "登录邮箱由 Supabase Auth 统一托管，暂不支持在此直接修改。",
      emailLabel: "邮箱",
      unavailableTitle: "个人资料暂不可用",
      displayNameLabel: "显示名称",
    },
    home: {
      eyebrow: "ClientFlow V1.5 · AI 驱动多租户 CRM",
      subtitle:
        "面向自由职业者与小型工作室的轻量 CRM 与项目管理平台：将非结构化客户需求一键转化为客户档案、项目预算、任务清单与实时营收看板。",
      cardTitle: "打通从客户线索到营收看板的完整闭环",
      cardDescription: "用户 → 客户 → 项目 → 任务 → 仪表盘，由 PostgreSQL 按账号严格多租户隔离。",
      highlights: [
        "AI 需求立项与拆解：将零散客户邮件或微信需求自动转化为客户、项目、交付任务与商业风险提示",
        "统一客户目录：集中管理联系人信息、备注与历史关联项目",
        "项目与预算跟踪：支持状态流转、合同金额、排期与数据库级外键防误删保护",
        "任务协同与自动进度：按优先级管理交付项，一键标记完成即可自动刷新项目进度",
        "实时营收仪表盘：一屏掌握已确认营收、在途管线金额与临期/逾期提醒",
        "行级安全策略（RLS）：所有数据表均启用仅限本人访问策略与服务端会话鉴权",
      ],
    },
    demo: {
      bannerTitle: "交互式演示模式",
      bannerBody:
        "无需注册，在浏览器沙盒中安全体验示例数据与 AI 需求立项；刷新页面即恢复初始状态。",
      resetSampleData: "重置示例数据",
      dashboardTitle: "仪表盘",
      dashboardSubtitle: "基于示例数据的实时营收指标、项目进度与近期截止提醒。",
      tryAiBriefIntake: "体验 AI 需求立项",
      intakeAddedTitle: "已将 AI 立项方案写入演示工作台",
      completedRevenue: "已确认营收",
      pipelinePrefix: "在途管线：",
      totalClients: "客户总数",
      sampleAgencyRoster: "示例工作室客户名录",
      activeProjects: "活跃项目",
      activeProjectsHint: "包含规划中、进行中与暂停",
      openTasks: "待完成任务",
      openTasksHint: "在任务页勾选完成可实时联动更新",
      recentProjects: "近期项目",
      recentProjectsDesc: "项目进度条根据任务完成状态自动计算。",
      noTasks: "暂无任务",
      doneSuffix: "已完成",
      upcomingDeadlines: "近期截止提醒",
      upcomingDeadlinesDesc: "按截止日期排序的未完成项目与任务。",
      kindProject: "项目",
      kindTask: "任务",
      overduePrefix: "已逾期 ·",
      duePrefix: "截止",
      clientsTitle: "客户目录",
      clientsSubtitle: "示例客户联系人与公司信息。",
      projectsTitle: "项目管理",
      projectsSubtitle: "根据演示任务实时计算交付进度的项目列表。",
      tasksTitle: "任务清单",
      tasksSubtitle: "点击「标记完成」或「重新打开」，实时查看项目进度与仪表盘指标联动变化。",
      markDone: "标记完成",
      reopen: "重新打开",
      percentDoneSuffix: "已完成",
      roleSwitcherAria: "切换演示角色",
      planSwitcherAria: "切换演示套餐",
      sectionsAria: "演示模块导航",
      mobileSectionAria: "移动端演示模块导航",
      sectionSrLabel: "当前模块",
      keyMetricsAria: "核心指标",
      demoTasksAria: "演示任务列表",
      demoTeamMembersAria: "演示团队成员",
      viewerReadOnlyTitle: "只读访客角色不可操作",
      analyzeErrorFallback: "暂时无法解析该需求描述。",
      seatsUnlimitedSuffix: " 个席位（无上限）",
      seatsUsedMiddle: " / ",
      seatsUsedSuffix: " 个席位已用",
      inviteEmailLabel: "邮箱",
      inviteNameLabel: "姓名",
      inviteRoleLabel: "角色",
      statusActiveCycle: "状态：生效中 · 下次账单周期 2026-12-01",
      currentPlanBadge: "当前套餐",
      activeOnPrefix: "当前使用 ",
      switchToPrefix: "切换为 ",
      invoiceHistoryTitle: "发票历史",
      invoiceHistoryDescPrefix: "示例 Stripe 发票记录（正式环境通过带幂等账本的 ",
      invoiceHistoryDescSuffix: " 自动同步）。",
      colDate: "日期",
      colDescription: "描述",
      colAmount: "金额",
      colStatus: "状态",
      simulatedPlanSuffix: " 套餐（按月 · 模拟结账）",
    },
    ai: {
      badgeIntake: "AI 需求立项引擎",
      badgeTrust: "Zod 强校验 · 人机协同复核 · 支持自带 Key (BYOK)",
      pageTitle: "AI 需求立项工作台",
      pageSubtitle:
        "粘贴任意中英文客户邮件、微信沟通记录或会议纪要。ClientFlow 自动提取客户档案、项目预算排期、带优先级的交付任务与商业风险提示，由你人工确认后再写入工作台。",
      errorTitle: "无法完成本次解析",
      step1Title: "1. 粘贴客户原始需求",
      step1Desc: "可直接点击下方样例一键体验，或粘贴你自己的真实客户需求（支持中英文）。",
      briefLabel: "客户需求 / 邮件 / 会议纪要",
      briefPlaceholder: "粘贴客户发来的需求描述、邮件正文或微信聊天整理...",
      byokTitleOptional: "使用你自己的 API Key（BYOK · 可选）",
      byokActivePrefix: "已启用自带密钥 (BYOK)",
      byokSandboxHint: "留空则免费使用内置沙盒解析器",
      clearKey: "清除密钥",
      configureKey: "配置 API Key",
      hideKeySettings: "收起密钥设置",
      providerPreset: "模型服务商预设",
      yourApiKey: "你的 API Key",
      baseUrlLabel: "接口 Base URL（仅限公网 HTTPS）",
      modelLabel: "模型名称",
      securityNotice:
        "你的 API Key 仅保留在当前浏览器标签页内存中（绝不写入 localStorage、Cookie 或数据库），仅在本次请求经 HTTPS 转发且服务端不记录任何日志。刷新页面即刻清除。",
      noWriteHint: "在下方人工复核并点击确认前，系统不会向你的工作台写入任何数据。",
      analyzingBtn: "正在解析需求...",
      generateBtn: "生成结构化立项方案",
      generateByokBtn: "使用你的 API Key 实时解析",
      step2Title: "2. 人工复核与编辑立项草案",
      badgeLiveByok: "实时大模型 (BYOK)",
      badgeLive: "实时大模型",
      badgeSandbox: "沙盒解析器",
      tokensSuffix: "tokens",
      assumptionsTitle: "范围假设（Scope Assumptions）",
      noAssumptions: "暂未标记额外范围假设。",
      risksTitle: "商业与交付风险（Commercial Risks）",
      noRisks: "暂未发现明显商业风险。",
      clientProfileTitle: "客户档案",
      clientProfileDescWorkspace: "可关联已有客户，或根据提取结果新建客户档案。",
      clientProfileDescDemo: "保存前请核对提取出的客户联系信息。",
      clientTargetLabel: "归属客户",
      createNewClientOption: "根据方案新建客户",
      existingClientLinkedNotice: "新建的项目和任务将直接关联到你选择的已有客户。",
      clientName: "客户姓名",
      company: "公司 / 团队",
      email: "邮箱",
      phone: "联系电话",
      projectScopeTitle: "项目范围与报价估算",
      projectScopeDesc: "可自由调整项目名称、预估金额、初始状态或起止日期。",
      projectName: "项目名称",
      estimatedValue: "预估金额（USD）",
      initialStatus: "初始状态",
      startDate: "开始日期",
      dueDate: "截止日期",
      deliverableTasksTitle: "交付任务清单",
      deliverableTasksDesc: "确认入库前可任意编辑、调整优先级、增删交付任务。",
      addTask: "添加任务",
      taskPrefix: "任务",
      taskTitlePlaceholder: "输入交付任务标题",
      priorityLabel: "优先级",
      discardDraft: "放弃草案",
      creatingBtn: "正在创建记录...",
      approveDemoBtn: "确认并写入演示工作台",
      approveWorkspaceBtn: "确认并创建到工作台",
      sampleBriefsAria: "客户需求样例",
      proposalReviewAria: "AI 立项草案复核",
      removeTaskPrefix: "移除任务 ",
      analyzeRetryError: "暂时无法解析该需求，请稍后重试。",
      analyzeConfigError: "请检查您的 API Key、HTTPS 接口地址与模型名称。",
      reviewFieldsError: "保存前请检查并修正标红的字段。",
    },
  },
};
