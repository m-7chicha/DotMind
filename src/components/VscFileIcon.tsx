import {
  VscBeaker,
  VscBook,
  VscBookmark,
  VscCalendar,
  VscChecklist,
  VscCommentDiscussion,
  VscFileCode,
  VscFileMedia,
  VscFilePdf,
  VscFolderLibrary,
  VscJson,
  VscLaw,
  VscLightbulb,
  VscMarkdown,
  VscNote,
  VscPerson,
  VscProject,
  VscQuestion,
  VscReferences,
  VscSymbolClass,
  VscTable,
  VscTelescope,
} from 'react-icons/vsc';
import { isSystemDocNode, type KnowledgeNode } from '../shared/types.ts';

interface VscFileIconProps {
  node: Pick<KnowledgeNode, 'id' | 'title' | 'type' | 'origin' | 'tags' | 'metadata'>;
  className?: string;
}

/**
 * Renders a distinct, easily discoverable VS Code Codicon tailored to the file extension
 * or semantic knowledge node type.
 */
export function VscFileIcon({ node, className = 'w-3.5 h-3.5 shrink-0' }: VscFileIconProps) {
  if (isSystemDocNode(node)) {
    return <VscBook className={`${className} text-[#F5C451]`} />;
  }

  const lowerTitle = node.title.toLowerCase();
  const lowerOrigin = (node.origin || '').toLowerCase();
  const combined = `${lowerTitle} ${lowerOrigin}`;

  if (combined.includes('.pdf') || node.tags.includes('pdf')) {
    return <VscFilePdf className={`${className} text-[#F87171]`} />;
  }
  if (
    combined.includes('.xlsx') ||
    combined.includes('.xls') ||
    combined.includes('.csv') ||
    combined.includes('.tsv') ||
    node.tags.includes('csv') ||
    node.tags.includes('xlsx')
  ) {
    return <VscTable className={`${className} text-[#34D399]`} />;
  }
  if (combined.includes('.json') || node.tags.includes('json')) {
    return <VscJson className={`${className} text-[#FBBF24]`} />;
  }
  if (combined.includes('.xml') || combined.includes('.ts') || combined.includes('.js')) {
    return <VscFileCode className={`${className} text-[#60A5FA]`} />;
  }
  if (/\.(png|jpe?g|webp|svg|gif)\b/.test(combined)) {
    return <VscFileMedia className={`${className} text-[#C084FC]`} />;
  }
  if (node.origin === 'daily_note' || node.tags.includes('daily-note')) {
    return <VscCalendar className={`${className} text-[#F59E0B]`} />;
  }

  switch (node.type) {
    case 'Document':
      return <VscMarkdown className={`${className} text-[#A78BFA]`} />;
    case 'Decision':
      return <VscLaw className={`${className} text-[#38BDF8]`} />;
    case 'Project':
      return <VscProject className={`${className} text-[#38BDF8]`} />;
    case 'Research':
      return <VscTelescope className={`${className} text-[#2DD4BF]`} />;
    case 'Experiment':
    case 'Hypothesis':
      return <VscBeaker className={`${className} text-[#FB7185]`} />;
    case 'Task':
      return <VscChecklist className={`${className} text-[#4ADE80]`} />;
    case 'Conversation':
      return <VscCommentDiscussion className={`${className} text-[#FBBF24]`} />;
    case 'Person':
      return <VscPerson className={`${className} text-[#F472B6]`} />;
    case 'Insight':
    case 'Thought':
      return <VscLightbulb className={`${className} text-[#FDE047]`} />;
    case 'Question':
      return <VscQuestion className={`${className} text-[#FB923C]`} />;
    case 'Concept':
      return <VscSymbolClass className={`${className} text-[#818CF8]`} />;
    case 'Reference':
    case 'Source':
      return <VscReferences className={`${className} text-[#93C5FD]`} />;
    case 'Collection':
      return <VscFolderLibrary className={`${className} text-[#C4B5FD]`} />;
    case 'Event':
      return <VscBookmark className={`${className} text-[#F59E0B]`} />;
    default:
      return <VscNote className={`${className} text-[#A3A3A3]`} />;
  }
}
