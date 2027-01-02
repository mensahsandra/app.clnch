import type { HelperId } from './types.ts';

export const HELPER_TOOL_ALLOWLIST: Record<HelperId, readonly string[]> = {
  jobs: [
    'get_profile',
    'get_context',
    'search_opportunities',
    'search_history',
    'read_file',
    'link_log',
    'retrieve_web',
    'extract_opportunity',
    'suggest_opportunity',
    'assess_fit',
    'find_recent_roles',
    'create_handoff',
    'request_approval',
  ],
  scholarships: [
    'get_profile',
    'search_opportunities',
    'search_history',
    'read_file',
    'eligibility_check',
    'deadline_check',
    'request_approval',
    'create_handoff',
  ],
  funding: [
    'get_profile',
    'search_opportunities',
    'search_history',
    'eligibility_check',
    'deadline_check',
    'assess_fit',
    'request_approval',
    'create_handoff',
  ],
  interview: [
    'get_profile',
    'search_opportunities',
    'search_history',
    'stories',
    'request_approval',
  ],
  direct: [
    'retrieve_web',
    'get_context',
    'get_profile',
    'assess_fit',
    'prepare_action',
    'request_approval',
    'search_history',
    'search_opportunities',
  ],
};

export function isToolAllowed(helper: HelperId, toolName: string): boolean {
  return HELPER_TOOL_ALLOWLIST[helper].includes(toolName);
}

export function assertToolAllowed(helper: HelperId, toolName: string): void {
  if (!isToolAllowed(helper, toolName)) {
    throw new Error(`Helper "${helper}" is not allowed to call tool "${toolName}".`);
  }
}
