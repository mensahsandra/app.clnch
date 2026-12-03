import { ToolRegistry } from '../registry';
import { retrieveWebTool } from './retrieve-web.tool';
import { getContextTool } from './get-context.tool';
import { getProfileTool } from './get-profile.tool';
import { assessFitTool } from './assess-fit.tool';
import { prepareActionTool } from './prepare-action.tool';
import { requestApprovalTool } from './request-approval.tool';

export {
  retrieveWebTool,
  getContextTool,
  getProfileTool,
  assessFitTool,
  prepareActionTool,
  requestApprovalTool,
};

/**
 * Registers all 6 verified CLNCH capability tools into the provided ToolRegistry.
 */
export function registerAllClnchTools(registry: ToolRegistry): void {
  registry.register(retrieveWebTool);
  registry.register(getContextTool);
  registry.register(getProfileTool);
  registry.register(assessFitTool);
  registry.register(prepareActionTool);
  registry.register(requestApprovalTool);
}
