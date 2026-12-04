import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderPlus,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  PROJECT_TYPES,
  type CollaborationMessage,
  type KnowledgeNode,
  type NeuralHealthReport,
  type ProjectMember,
  type ProjectUniverse,
} from '../shared/types.ts';

const PROJECT_COLORS = [
  '#38BDF8',
  '#10B981',
  '#F59E0B',
  '#F43F5E',
  '#A78BFA',
  '#EC4899',
];

interface CollaborationPanelProps {
  initialTab?: 'collaboration' | 'health';
  projects: ProjectUniverse[];
  nodes: KnowledgeNode[];
  activeProjectId: string | 'all';
  members: ProjectMember[];
  conversations: CollaborationMessage[];
  neuralHealth: NeuralHealthReport | null;
  editRequestSignal?: number;
  onSelectProject: (projectId: string | 'all') => void;
  onCreateProject: (input: {
    name: string;
    description: string;
    projectType: string;
    status: 'active' | 'planning' | 'archived';
    color: string;
  }) => Promise<void>;
  onUpdateProject: (
    projectId: string,
    patch: Partial<{
      name: string;
      description: string;
      projectType: string;
      status: 'active' | 'planning' | 'archived';
      color: string;
    }>,
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onCreateProjectNote: (projectId: string) => Promise<void>;
  onOpenNodeInEditor: (nodeId: string) => void;
  onSendMessage: (input: {
    projectId: string;
    channelType: CollaborationMessage['channelType'];
    message: string;
  }) => Promise<void>;
  onInviteMember: (input: {
    projectId: string;
    name: string;
    email: string;
    role: ProjectMember['role'];
  }) => Promise<void>;
  onClose: () => void;
}

export function CollaborationPanel({
  initialTab = 'collaboration',
  projects,
  nodes,
  activeProjectId,
  members,
  conversations,
  neuralHealth,
  editRequestSignal = 0,
  onSelectProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onCreateProjectNote,
  onOpenNodeInEditor,
  onSendMessage,
  onInviteMember,
  onClose,
}: CollaborationPanelProps) {
  const [subTab, setSubTab] = useState<'collaboration' | 'health'>(initialTab);
  const currentProjectId =
    activeProjectId !== 'all' ? activeProjectId : projects[0]?.id ?? '';
  const currentProject = projects.find((p) => p.id === currentProjectId) ?? null;

  const [channelType, setChannelType] =
    useState<CollaborationMessage['channelType']>('project_chat');
  const [messageInput, setMessageInput] = useState('');

  // Create project form
  const [showNewProj, setShowNewProj] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjType, setNewProjType] = useState<string>(PROJECT_TYPES[0]);
  const [newProjCustomType, setNewProjCustomType] = useState('');
  const [newProjStatus, setNewProjStatus] = useState<'active' | 'planning' | 'archived'>('active');
  const [newProjColor, setNewProjColor] = useState('#38BDF8');

  // Edit project form
  const [showEditProj, setShowEditProj] = useState(false);
  const [editProjName, setEditProjName] = useState('');
  const [editProjDesc, setEditProjDesc] = useState('');
  const [editProjType, setEditProjType] = useState<string>(PROJECT_TYPES[0]);
  const [editProjCustomType, setEditProjCustomType] = useState('');
  const [editProjStatus, setEditProjStatus] = useState<'active' | 'planning' | 'archived'>('active');
  const [editProjColor, setEditProjColor] = useState('#38BDF8');
  const [confirmDeleteProj, setConfirmDeleteProj] = useState(false);

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectMember['role']>('Editor');

  const syncEditFormFromProject = (proj: ProjectUniverse | null) => {
    if (!proj) return;
    setEditProjName(proj.name);
    setEditProjDesc(proj.description);
    const isBuiltIn = (PROJECT_TYPES as readonly string[]).includes(proj.projectType);
    if (isBuiltIn && proj.projectType !== 'Custom') {
      setEditProjType(proj.projectType);
      setEditProjCustomType('');
    } else {
      setEditProjType('Custom');
      setEditProjCustomType(proj.projectType === 'Custom' ? '' : proj.projectType);
    }
    setEditProjStatus(proj.status ?? 'active');
    setEditProjColor(proj.color ?? '#38BDF8');
    setConfirmDeleteProj(false);
  };

  useEffect(() => {
    syncEditFormFromProject(currentProject);
  }, [currentProjectId, currentProject?.name, currentProject?.projectType, currentProject?.status, currentProject?.color]);

  useEffect(() => {
    if (editRequestSignal > 0 && currentProject) {
      setSubTab('collaboration');
      syncEditFormFromProject(currentProject);
      setShowNewProj(false);
      setShowEditProj(true);
    }
  }, [editRequestSignal]);

  const projectNodes = nodes.filter((n) => n.projectIds.includes(currentProjectId));
  const projectMembers = members.filter((m) => m.projectId === currentProjectId);
  const projectMessages = conversations.filter(
    (c) => c.projectId === currentProjectId && c.channelType === channelType,
  );

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProjectId || !messageInput.trim()) return;
    await onSendMessage({
      projectId: currentProjectId,
      channelType,
      message: messageInput.trim(),
    });
    setMessageInput('');
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProjectId || !inviteName.trim() || !inviteEmail.trim()) return;
    await onInviteMember({
      projectId: currentProjectId,
      name: inviteName.trim(),
      email: inviteEmail.trim(),
      role: inviteRole,
    });
    setInviteName('');
    setInviteEmail('');
  };

  return (
    <div className="w-full h-full bg-[#090909] flex flex-col overflow-hidden">
      <div className="px-5 py-2.5 border-b border-[#242424] bg-[#121212] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setSubTab('collaboration')}
            className={`text-xs font-semibold flex items-center gap-1.5 pb-0.5 border-b-2 ${
              subTab === 'collaboration'
                ? 'border-[#F5F5F5] text-[#F5F5F5]'
                : 'border-transparent text-[#8A8A8A]'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> Project Workspaces & Teams
          </button>
          <button
            type="button"
            onClick={() => setSubTab('health')}
            className={`text-xs font-semibold flex items-center gap-1.5 pb-0.5 border-b-2 ${
              subTab === 'health'
                ? 'border-[#F5F5F5] text-[#F5F5F5]'
                : 'border-transparent text-[#8A8A8A]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" /> Neural Health Diagnostics
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-1 text-xs text-[#BDBDBD] hover:text-[#F5F5F5] flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Workspace
        </button>
      </div>

      {subTab === 'collaboration' ? (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left: Project Selector, Edit/Create, Members & Invites */}
          <div className="w-[330px] shrink-0 border-r border-[#242424] bg-[#101010] p-4 flex flex-col gap-4 overflow-y-auto">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-[#8A8A8A]">Project Universe</label>
                <div className="flex items-center gap-2.5">
                  {currentProject && (
                    <button
                      type="button"
                      onClick={() => {
                        syncEditFormFromProject(currentProject);
                        setShowNewProj(false);
                        setShowEditProj((v) => !v);
                      }}
                      className="text-[11px] text-[#BDBDBD] hover:text-[#F5F5F5] flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" /> Edit
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowEditProj(false);
                      setShowNewProj((v) => !v);
                    }}
                    className="text-[11px] text-[#38BDF8] hover:underline flex items-center gap-1"
                  >
                    <FolderPlus className="w-3 h-3" /> New Project
                  </button>
                </div>
              </div>

              <select
                value={currentProjectId}
                onChange={(e) => onSelectProject(e.target.value)}
                className="w-full bg-[#080808] border border-[#2C2C2C] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.projectType})
                  </option>
                ))}
              </select>

              {currentProject && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                    <span
                      className="w-2.5 h-2.5 shrink-0"
                      style={{ backgroundColor: currentProject.color }}
                    />
                    <span className="px-1.5 py-0.5 bg-[#181818] border border-[#2B2B2B] text-[#E5E5E5]">
                      {currentProject.projectType || 'Engineering'}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 border uppercase ${
                        currentProject.status === 'active'
                          ? 'border-[#10B981]/40 text-[#10B981]'
                          : currentProject.status === 'planning'
                            ? 'border-[#F59E0B]/40 text-[#F59E0B]'
                            : 'border-[#525252] text-[#8A8A8A]'
                      }`}
                    >
                      {currentProject.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9E9E9E] leading-relaxed">
                    {currentProject.description}
                  </p>
                </div>
              )}

              {showEditProj && currentProject && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!editProjName.trim()) return;
                    const resolvedType =
                      editProjType === 'Custom'
                        ? editProjCustomType.trim() || 'Custom'
                        : editProjType;
                    await onUpdateProject(currentProject.id, {
                      name: editProjName.trim(),
                      description: editProjDesc.trim(),
                      projectType: resolvedType,
                      status: editProjStatus,
                      color: editProjColor,
                    });
                    setShowEditProj(false);
                  }}
                  className="p-3 border border-[#38BDF8]/40 bg-[#0B0B0B] space-y-2.5 text-xs"
                >
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#38BDF8]">
                    <span>Edit Project</span>
                    <button
                      type="button"
                      onClick={() => setShowEditProj(false)}
                      className="text-[#8A8A8A] hover:text-[#F5F5F5]"
                    >
                      Close
                    </button>
                  </div>
                  <input
                    value={editProjName}
                    onChange={(e) => setEditProjName(e.target.value)}
                    placeholder="Project name..."
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                  />
                  <textarea
                    rows={2}
                    value={editProjDesc}
                    onChange={(e) => setEditProjDesc(e.target.value)}
                    placeholder="Description..."
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5] resize-none"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={editProjType}
                      onChange={(e) => setEditProjType(e.target.value)}
                      className="bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                    >
                      {PROJECT_TYPES.map((pt) => (
                        <option key={pt} value={pt}>
                          {pt}
                        </option>
                      ))}
                    </select>
                    <select
                      value={editProjStatus}
                      onChange={(e) =>
                        setEditProjStatus(e.target.value as 'active' | 'planning' | 'archived')
                      }
                      className="bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                    >
                      <option value="active">Active</option>
                      <option value="planning">Planning</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                  {editProjType === 'Custom' && (
                    <input
                      value={editProjCustomType}
                      onChange={(e) => setEditProjCustomType(e.target.value)}
                      placeholder="Custom project type (e.g. Legal, Robotics)..."
                      className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                    />
                  )}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#8A8A8A]">Color:</span>
                    {PROJECT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setEditProjColor(c)}
                        className={`w-4 h-4 border ${
                          editProjColor === c ? 'border-[#FFFFFF] scale-110' : 'border-[#262626]'
                        }`}
                        style={{ backgroundColor: c }}
                        title={c}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      className="flex-1 py-1 bg-[#F5F5F5] text-[#050505] text-xs font-semibold"
                    >
                      Save Changes
                    </button>
                    {!confirmDeleteProj ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProj(true)}
                        className="px-2 py-1 border border-[#F43F5E]/40 text-[#F43F5E] hover:bg-[#F43F5E]/10"
                        title="Delete Project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteProject(currentProject.id);
                          setConfirmDeleteProj(false);
                          setShowEditProj(false);
                        }}
                        className="px-2 py-1 bg-[#F43F5E] text-[#FFFFFF] text-[11px] font-semibold"
                      >
                        Confirm Delete
                      </button>
                    )}
                  </div>
                </form>
              )}

              {showNewProj && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newProjName.trim()) return;
                    const resolvedType =
                      newProjType === 'Custom'
                        ? newProjCustomType.trim() || 'Custom'
                        : newProjType;
                    await onCreateProject({
                      name: newProjName.trim(),
                      description: newProjDesc.trim(),
                      projectType: resolvedType,
                      status: newProjStatus,
                      color: newProjColor,
                    });
                    setNewProjName('');
                    setNewProjDesc('');
                    setNewProjCustomType('');
                    setShowNewProj(false);
                  }}
                  className="p-3 border border-[#333333] bg-[#0B0B0B] space-y-2 text-xs"
                >
                  <div className="text-[11px] font-mono text-[#E5E5E5]">New Project</div>
                  <input
                    autoFocus
                    value={newProjName}
                    onChange={(e) => setNewProjName(e.target.value)}
                    placeholder="Project name..."
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                  />
                  <input
                    value={newProjDesc}
                    onChange={(e) => setNewProjDesc(e.target.value)}
                    placeholder="Short description..."
                    className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                  />
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={newProjType}
                      onChange={(e) => setNewProjType(e.target.value)}
                      className="bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                    >
                      {PROJECT_TYPES.map((pt) => (
                        <option key={pt} value={pt}>
                          {pt}
                        </option>
                      ))}
                    </select>
                    <select
                      value={newProjStatus}
                      onChange={(e) =>
                        setNewProjStatus(e.target.value as 'active' | 'planning' | 'archived')
                      }
                      className="bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                    >
                      <option value="active">Active</option>
                      <option value="planning">Planning</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                  {newProjType === 'Custom' && (
                    <input
                      value={newProjCustomType}
                      onChange={(e) => setNewProjCustomType(e.target.value)}
                      placeholder="Custom project type..."
                      className="w-full bg-[#151515] border border-[#2F2F2F] px-2 py-1 text-xs text-[#F5F5F5]"
                    />
                  )}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-[#8A8A8A]">Color:</span>
                    {PROJECT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewProjColor(c)}
                        className={`w-4 h-4 border ${
                          newProjColor === c ? 'border-[#FFFFFF] scale-110' : 'border-[#262626]'
                        }`}
                        style={{ backgroundColor: c }}
                        title={c}
                      />
                    ))}
                  </div>
                  <button type="submit" className="w-full py-1 bg-[#F5F5F5] text-[#050505] text-xs font-semibold">
                    Create Project
                  </button>
                </form>
              )}
            </div>

            <div className="border-t border-[#242424] pt-3 space-y-2">
              <div className="text-xs font-semibold text-[#F5F5F5]">
                Collaborators & Roles ({projectMembers.length})
              </div>
              {projectMembers.map((m) => (
                <div
                  key={m.id}
                  className="border border-[#242424] bg-[#0B0B0B] px-3 py-2 flex items-center justify-between text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-[#F5F5F5] truncate">{m.name}</div>
                    <div className="text-[11px] font-mono text-[#737373] truncate">{m.email}</div>
                  </div>
                  <span className="text-[11px] font-mono text-[#38BDF8] shrink-0">{m.role}</span>
                </div>
              ))}
            </div>

            <form onSubmit={handleInvite} className="border-t border-[#242424] pt-3 space-y-2 text-xs">
              <div className="font-semibold text-[#F5F5F5] flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" /> Add Collaborator
              </div>
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Collaborator name"
                className="w-full bg-[#080808] border border-[#2C2C2C] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              />
              <input
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="email@domain.org"
                className="w-full bg-[#080808] border border-[#2C2C2C] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as ProjectMember['role'])}
                className="w-full bg-[#080808] border border-[#2C2C2C] px-2.5 py-1.5 text-xs text-[#F5F5F5]"
              >
                <option value="Administrator">Administrator</option>
                <option value="Editor">Editor</option>
                <option value="Contributor">Contributor</option>
                <option value="Viewer">Viewer</option>
              </select>
              <button type="submit" className="w-full py-1.5 bg-[#F5F5F5] text-[#050505] font-semibold">
                Add to Project
              </button>
            </form>
          </div>

          {/* Center + Right: Project Knowledge Items + Discussion Channels */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {/* Project Notes & Documents Grid */}
            <div className="p-4 border-b border-[#242424] bg-[#0B0B0B] max-h-[46%] overflow-y-auto shrink-0">
              <div className="flex items-center justify-between mb-3">
                <div className="text-xs font-semibold text-[#F5F5F5] flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 text-[#BDBDBD]" />
                  Project Knowledge Items ({projectNodes.length})
                </div>
                {currentProjectId && (
                  <button
                    type="button"
                    onClick={() => onCreateProjectNote(currentProjectId)}
                    className="px-2.5 py-1 bg-[#F5F5F5] text-[#050505] text-[11px] font-semibold flex items-center gap-1"
                  >
                    <FilePlus2 className="w-3 h-3" /> New Note in Project
                  </button>
                )}
              </div>
              {projectNodes.length === 0 ? (
                <p className="text-xs text-[#737373]">No notes linked to this project yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {projectNodes.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => onOpenNodeInEditor(n.id)}
                      className="text-left border border-[#242424] bg-[#131313] hover:border-[#4A4A4A] p-3 space-y-1 transition-colors"
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#8A8A8A]">
                        <span>{n.type} · {n.region}</span>
                        <ExternalLink className="w-3 h-3 text-[#737373]" />
                      </div>
                      <div className="text-xs font-semibold text-[#F5F5F5] truncate">{n.title}</div>
                      <div className="text-[11px] text-[#8A8A8A] line-clamp-2">
                        {n.content.replace(/[#`*]/g, '').slice(0, 110)}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Project Channels */}
            <div className="px-4 py-2 border-b border-[#242424] bg-[#101010] flex items-center gap-2 text-xs shrink-0">
              {(
                [
                  { id: 'project_chat', label: 'Project Chat' },
                  { id: 'node_discussion', label: 'Node Discussions' },
                ] as const
              ).map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setChannelType(ch.id)}
                  className={`px-3 py-1 border text-xs ${
                    channelType === ch.id
                      ? 'border-[#F5F5F5] bg-[#1B1B1B] text-[#F5F5F5]'
                      : 'border-transparent text-[#8A8A8A] hover:text-[#BDBDBD]'
                  }`}
                >
                  {ch.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {projectMessages.length === 0 && (
                <div className="text-xs text-[#737373] py-6 text-center">
                  <MessageSquare className="w-5 h-5 mx-auto mb-2 opacity-50" />
                  No messages in this channel yet.
                </div>
              )}
              {projectMessages.map((msg) => (
                <div key={msg.id} className="border border-[#242424] bg-[#131313] p-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#F5F5F5]">
                      {msg.author} · <span className="text-[#38BDF8] font-mono">{msg.authorRole}</span>
                    </span>
                    <span className="font-mono text-[#737373]">
                      {msg.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-[#D4D4D4] leading-relaxed">{msg.message}</p>
                  {msg.nodeId && (
                    <button
                      type="button"
                      onClick={() => onOpenNodeInEditor(msg.nodeId!)}
                      className="text-[11px] font-mono text-[#10B981] hover:underline"
                    >
                      Open linked note in editor →
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={handleSend}
              className="p-3 border-t border-[#242424] bg-[#121212] flex items-center gap-2 shrink-0"
            >
              <input
                value={messageInput}
                onChange={(e) => setMessageInput(e.target.value)}
                placeholder="Write a persistent project message..."
                className="flex-1 bg-[#080808] border border-[#2C2C2C] px-3 py-1.5 text-xs text-[#F5F5F5] focus:outline-none focus:border-[#F5F5F5]"
              />
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#F5F5F5] text-[#050505] text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {neuralHealth && (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="border border-[#242424] bg-[#131313] p-3.5">
                  <div className="text-[11px] text-[#8A8A8A]">Active Knowledge Nodes</div>
                  <div className="text-xl font-mono font-semibold text-[#F5F5F5] mt-1">
                    {neuralHealth.totalNodes}
                  </div>
                </div>
                <div className="border border-[#242424] bg-[#131313] p-3.5">
                  <div className="text-[11px] text-[#8A8A8A]">Typed Relationships</div>
                  <div className="text-xl font-mono font-semibold text-[#F5F5F5] mt-1">
                    {neuralHealth.totalRelationships}
                  </div>
                </div>
                <div className="border border-[#242424] bg-[#131313] p-3.5">
                  <div className="text-[11px] text-[#8A8A8A]">Graph Connectivity</div>
                  <div className="text-xl font-mono font-semibold text-[#10B981] mt-1">
                    {(neuralHealth.connectedRatio * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="border border-[#242424] bg-[#131313] p-3.5">
                  <div className="text-[11px] text-[#8A8A8A]">Human-Verified Ratio</div>
                  <div className="text-xl font-mono font-semibold text-[#38BDF8] mt-1">
                    {(neuralHealth.verifiedRatio * 100).toFixed(1)}%
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#F5F5F5]">
                  Structural Integrity Findings ({neuralHealth.issues.length})
                </div>
                <p className="text-[11px] text-[#8A8A8A]">
                  Neural Health audits graph topology and provenance without mutating your notes.
                </p>
                {neuralHealth.issues.map((issue) => (
                  <div
                    key={issue.id}
                    className="border border-[#242424] bg-[#131313] p-3.5 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs font-semibold">
                        <AlertTriangle
                          className={`w-3.5 h-3.5 ${
                            issue.severity === 'critical'
                              ? 'text-[#F43F5E]'
                              : issue.severity === 'warning'
                                ? 'text-[#F59E0B]'
                                : 'text-[#38BDF8]'
                          }`}
                        />
                        <span className="text-[#F5F5F5]">{issue.title}</span>
                      </div>
                      <p className="text-xs text-[#BDBDBD]">{issue.explanation}</p>
                      <div className="text-[11px] font-mono text-[#737373]">{issue.evidence}</div>
                    </div>
                    {issue.nodeIds[0] && (
                      <button
                        type="button"
                        onClick={() => onOpenNodeInEditor(issue.nodeIds[0])}
                        className="px-3 py-1.5 border border-[#333333] text-xs text-[#F5F5F5] hover:bg-[#222222] shrink-0"
                      >
                        Open in Editor
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
