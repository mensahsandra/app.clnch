import { UsageStoreUnavailableError } from '../usage';
import type {
  AgentContext,
  CoreCapabilityName,
  ToolDefinition,
  ToolResult,
} from './types';

export type { CoreCapabilityName };

/**
 * Standard capability names identified in the Phase 3B Step 0 audit.
 * These will be wired to existing CLNCH services in Step 2.
 */
export const CORE_CAPABILITY_NAMES: readonly CoreCapabilityName[] = [
  'retrieve_web',
  'get_context',
  'get_profile',
  'assess_fit',
  'prepare_action',
  'request_approval',
] as const;

export class ToolRegistry {
  private tools: Map<string, ToolDefinition<any, any>> = new Map();

  /**
   * Registers a new tool definition.
   */
  public register<TInput = Record<string, unknown>, TOutput = unknown>(
    tool: ToolDefinition<TInput, TOutput>
  ): void {
    if (!tool.name || typeof tool.name !== 'string') {
      throw new Error('Tool registration failed: Tool must have a valid string name.');
    }
    if (!tool.execute || typeof tool.execute !== 'function') {
      throw new Error(`Tool registration failed for "${tool.name}": execute must be a function.`);
    }
    this.tools.set(tool.name, tool);
  }

  /**
   * Finds a tool by name.
   */
  public get(name: string): ToolDefinition<any, any> | undefined {
    return this.tools.get(name);
  }

  /**
   * Checks if a tool is registered.
   */
  public has(name: string): boolean {
    return this.tools.has(name);
  }

  /**
   * Lists all registered tools with public metadata.
   */
  public list(): ToolDefinition<any, any>[] {
    return Array.from(this.tools.values());
  }

  /**
   * Validates tool input against its schema and custom validator if defined.
   */
  public validateInput(
    name: string,
    input: Record<string, unknown>
  ): { valid: boolean; error?: string } {
    const tool = this.tools.get(name);
    if (!tool) {
      return { valid: false, error: `Tool "${name}" is not registered in registry.` };
    }

    // 1. Check required fields in schema
    if (tool.schema?.fields) {
      for (const [fieldName, fieldDef] of Object.entries(tool.schema.fields)) {
        if (fieldDef.required && (input[fieldName] === undefined || input[fieldName] === null)) {
          return {
            valid: false,
            error: `Missing required field "${fieldName}" for tool "${name}".`,
          };
        }

        if (input[fieldName] !== undefined && input[fieldName] !== null) {
          const val = input[fieldName];
          const expectedType = fieldDef.type;
          const actualType = Array.isArray(val) ? 'array' : typeof val;
          if (expectedType !== actualType) {
            return {
              valid: false,
              error: `Invalid type for field "${fieldName}" in tool "${name}": expected ${expectedType}, received ${actualType}.`,
            };
          }
        }
      }
    }

    // 2. Run custom validator if provided
    if (tool.validate) {
      try {
        const customCheck = tool.validate(input);
        if (!customCheck.valid) {
          return customCheck;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return { valid: false, error: `Validator exception for tool "${name}": ${msg}` };
      }
    }

    return { valid: true };
  }

  /**
   * Safely executes a registered tool with security, permission, and error boundaries.
   */
  public async execute<TInput = Record<string, unknown>, TOutput = unknown>(
    name: string,
    input: TInput,
    context: AgentContext
  ): Promise<ToolResult<TOutput>> {
    const tool = this.tools.get(name);
    if (!tool) {
      return {
        success: false,
        error: `Tool "${name}" not found.`,
      };
    }

    // Security check: authenticated boundary
    if (tool.security?.requiresAuth && !context.userId) {
      return {
        success: false,
        error: `Tool "${name}" requires an authenticated user session.`,
      };
    }

    // Input validation
    const validation = this.validateInput(name, (input as Record<string, unknown>) || {});
    if (!validation.valid) {
      return {
        success: false,
        error: validation.error || `Invalid input for tool "${name}".`,
      };
    }

    try {
      const result = await tool.execute(input, context);
      return result;
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Execution error in tool "${name}": ${message}`,
      };
    }
  }
}
