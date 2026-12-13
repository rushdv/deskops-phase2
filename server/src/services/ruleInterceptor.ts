import { TicketPriority } from '@prisma/client';

export interface TicketRuleInput {
  title: string;
  description: string;
  category: string;
  priority?: TicketPriority;
}

export interface RuleExecutionResult {
  modifiedPriority: TicketPriority;
  appliedRules: string[];
  isEscalated: boolean;
}

export class RuleInterceptor {
  private static HAZARD_KEYWORDS = [
    'damp',
    'gas leak',
    'gas smell',
    'gas hazard',
    'electrical hazard',
    'electrical fire',
    'sparking',
    'exposed wire',
    'hazard',
  ];

  private static CRITICAL_KEYWORDS = [
    ...RuleInterceptor.HAZARD_KEYWORDS,
    'flooding',
    'burst pipe',
    'sewage overflow',
  ];

  /**
   * Determines whether a ticket represents a damp, gas, or electrical hazard
   * under the Harrowfield Homes Trust client rule (FR-1.08, AC-1.5).
   */
  static isHazardTicket(input: Pick<TicketRuleInput, 'title' | 'description' | 'category'>): boolean {
    const combinedText = `${input.title} ${input.description} ${input.category}`.toLowerCase();
    return this.HAZARD_KEYWORDS.some((keyword) => combinedText.includes(keyword));
  }

  /**
   * Evaluates inbound ticket against Team 6 (Harrowfield Homes Trust) client-specific business rules (FR-1.08, AC-1.5).
   * Automatically elevates priority to URGENT if damp, gas, electrical, or critical safety hazard keywords are detected.
   */
  static applyCreationRules(input: TicketRuleInput): RuleExecutionResult {
    const combinedText = `${input.title} ${input.description}`.toLowerCase();
    const appliedRules: string[] = [];
    let priority: TicketPriority = input.priority || TicketPriority.MEDIUM;
    let isEscalated = false;

    // Rule 1: Emergency & Safety Hazard Auto-Escalation (damp, gas, electrical hazards)
    const matchedKeyword = this.CRITICAL_KEYWORDS.find((keyword) => combinedText.includes(keyword));

    if (matchedKeyword || this.isHazardTicket(input)) {
      priority = TicketPriority.URGENT;
      isEscalated = true;
      appliedRules.push(
        `RULE_SAFETY_HAZARD_ELEVATION: Elevated to URGENT due to detected hazard '${matchedKeyword || input.category}'`
      );
    }

    // Rule 2: Water damage priority floor (Plumbing category with flooding)
    if (input.category.toLowerCase() === 'plumbing' && combinedText.includes('water leak')) {
      if (priority === TicketPriority.LOW) {
        priority = TicketPriority.HIGH;
        appliedRules.push('RULE_WATER_DAMAGE_FLOOR: Minimum priority elevated to HIGH');
      }
    }

    return {
      modifiedPriority: priority,
      appliedRules,
      isEscalated,
    };
  }
}
