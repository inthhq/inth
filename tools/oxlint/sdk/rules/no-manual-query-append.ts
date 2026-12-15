import { defineRule } from "vite-plus/lint/plugins";

interface AstNode {
  argument?: AstNode;
  arguments?: AstNode[];
  callee?: AstNode;
  computed?: boolean;
  left?: AstNode;
  name?: string;
  property?: AstNode;
  right?: AstNode;
  type: string;
  value?: unknown;
}

const isStringLiteral = (
  node: AstNode | null | undefined,
  expected: string
): boolean => node?.type === "Literal" && node.value === expected;

const isQuestionQueryCheck = (node: AstNode | null | undefined): boolean => {
  if (!node) {
    return false;
  }
  if (node.type === "UnaryExpression") {
    return isQuestionQueryCheck(node.argument);
  }
  if (node.type === "BinaryExpression") {
    return isQuestionQueryCheck(node.left) || isQuestionQueryCheck(node.right);
  }
  if (
    node.type !== "CallExpression" ||
    node.callee?.type !== "MemberExpression" ||
    node.callee.computed ||
    node.callee.property?.type !== "Identifier"
  ) {
    return false;
  }
  const method = node.callee.property.name;
  if (method !== "includes" && method !== "indexOf") {
    return false;
  }
  return isStringLiteral(node.arguments?.[0], "?");
};

/**
 * Bans hand-rolled `url.includes('?') ? '&' : '?'` query concatenation in SDK
 * source files. Manual concatenation puts new parameters after `#fragment`
 * (which browsers never send) and leaves duplicate keys behind.
 */
export const noManualQueryAppendRule = defineRule({
  create(context) {
    return {
      ConditionalExpression(node) {
        const ampThenQuestion =
          isStringLiteral(node.consequent, "&") &&
          isStringLiteral(node.alternate, "?");
        const questionThenAmp =
          isStringLiteral(node.consequent, "?") &&
          isStringLiteral(node.alternate, "&");
        if (!ampThenQuestion && !questionThenAmp) {
          return;
        }
        if (isQuestionQueryCheck(node.test)) {
          context.report({ messageId: "useAppendSearchParams", node });
        }
      },
    };
  },
  meta: {
    docs: {
      description:
        "Require appendSearchParams from @inth/sdk-schema/types instead of manual '?' / '&' URL concatenation.",
    },
    messages: {
      useAppendSearchParams:
        "Do not hand-roll `?` / `&` URL query concatenation; it drops parameters into `#fragment` and duplicates keys. Use `appendSearchParams` from `@inth/sdk-schema/types` (`packages/sdk/schema/src/shared/search-params.model.ts`).",
    },
    type: "problem",
  },
});
