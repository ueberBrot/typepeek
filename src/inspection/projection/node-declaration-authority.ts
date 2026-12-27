import {
  isExportDeclaration,
  isImportDeclaration,
  isImportEqualsDeclaration,
  isModuleBlock,
  isModuleDeclaration,
  isSourceFile,
  isStringLiteralLikeNode,
} from "tsrs/ast";
import type { Declaration, Node, SourceFile } from "tsrs/ast";
import { SymbolFlags } from "tsrs/async";
import type { Checker, Program, Symbol as CompilerSymbol } from "tsrs/async";

import {
  aliasedSymbol,
  symbolAtLocation,
} from "#typepeek/inspection/compiler/compiler-queries";
import { declarationsOf } from "#typepeek/inspection/compiler/compiler-session";
import { forEachChildAsync } from "#typepeek/inspection/compiler/compiler-traversal";
import { InspectionLimitError } from "#typepeek/inspection/model/errors";
import { DeclarationReferenceAuthority } from "#typepeek/inspection/projection/declaration-reference-authority";
import type { NodeProviderProgram } from "#typepeek/inspection/projection/declaration-reference-authority";
import { InferredReferenceScanner } from "#typepeek/inspection/projection/inferred-reference-scan";
import {
  isPublicProjectionChild,
  publicDeclarations,
  selectPublicStatements,
} from "#typepeek/inspection/projection/public-declaration-selection";
import { mapAsync } from "#typepeek/shared/async-collection";
import { hasBits } from "#typepeek/shared/integer-bits";

const MAX_DECLARATION_GRAPH_DEPTH = 256;

const reserveDeclarationGraphNode = function reserveDeclarationGraphNode(
  reserveTraversalNode: () => void,
  depth: number
): void {
  reserveTraversalNode();

  if (depth > MAX_DECLARATION_GRAPH_DEPTH) {
    throw InspectionLimitError.make({
      exceededBudget: "declaration-graph",
      message: "Inspection exceeded its declaration graph traversal limit.",
    });
  }
};

const enclosingModuleReference = function enclosingModuleReference(
  declaration: Declaration
): Node | undefined {
  let current: Node = declaration;

  while (!isSourceFile(current)) {
    if (
      isImportDeclaration(current) ||
      isImportEqualsDeclaration(current) ||
      isExportDeclaration(current)
    ) {
      return current;
    }

    current = current.parent;
  }

  return undefined;
};

const enqueueSymbolDeclarations = async function enqueueSymbolDeclarations(
  checker: Checker,
  symbol: CompilerSymbol | undefined,
  pendingSymbols: CompilerSymbol[],
  pendingNodes: Node[],
  visitedSymbols: Set<CompilerSymbol>
): Promise<void> {
  if (symbol === undefined || visitedSymbols.has(symbol)) {
    return;
  }

  visitedSymbols.add(symbol);

  const resolved = hasBits(symbol.flags, SymbolFlags.Alias)
    ? await aliasedSymbol(checker, symbol)
    : symbol;

  if (resolved !== symbol && !visitedSymbols.has(resolved)) {
    pendingSymbols.push(resolved);
  }

  for (const declaration of await publicDeclarations(
    checker,
    (await declarationsOf(symbol)) ?? []
  )) {
    pendingNodes.push(declaration);
    const moduleReference = enclosingModuleReference(declaration);

    if (moduleReference !== undefined) {
      pendingNodes.push(moduleReference);
    }
  }
};

const enqueueModuleExports = async function enqueueModuleExports(
  checker: Checker,
  node: Node,
  pendingNodes: Node[],
  pendingSymbols: CompilerSymbol[],
  selectedExportNames: ReadonlySet<string> | undefined
): Promise<void> {
  if (!isModuleDeclaration(node)) {
    return;
  }

  const symbol = await symbolAtLocation(checker, node.name);

  const nestedExportNames = isStringLiteralLikeNode(node.name)
    ? selectedExportNames
    : undefined;

  if (symbol !== undefined) {
    const exports = await checker.getExportsOfModule(symbol);
    pendingSymbols.push(
      ...(nestedExportNames === undefined
        ? exports
        : exports.filter((exportSymbol) =>
            nestedExportNames.has(exportSymbol.name)
          ))
    );
  }

  const { body } = node;

  if (
    body !== undefined &&
    isModuleBlock(body) &&
    nestedExportNames === undefined
  ) {
    pendingNodes.push(...(await selectPublicStatements(checker, body)));
  }
};

const scanPublicDeclaration = async function scanPublicDeclaration(options: {
  readonly authority: DeclarationReferenceAuthority;
  readonly inference: InferredReferenceScanner;
  readonly checker: Checker;
  readonly pendingNodes: Node[];
  readonly pendingSymbols: CompilerSymbol[];
  readonly reserveTraversalNode: () => void;
  readonly root: Node;
  readonly selectedExportNames: ReadonlySet<string> | undefined;
}): Promise<void> {
  const nodes: { readonly node: Node; readonly depth: number }[] = [];

  const visit = async (node: Node, depth: number): Promise<void> => {
    reserveDeclarationGraphNode(options.reserveTraversalNode, depth);

    nodes.push({ depth, node });
    await forEachChildAsync(node, async (child) => {
      if (await isPublicProjectionChild(options.checker, node, child)) {
        await visit(child, depth + 1);
      }
    });
  };

  if (isSourceFile(options.root)) {
    options.reserveTraversalNode();

    await options.authority.inspectNode(options.root);

    return;
  }

  await visit(options.root, 0);
  await options.authority.prefetch(nodes.map(({ node }) => node));

  await mapAsync(nodes, async ({ node, depth }) => {
    const symbol = await options.authority.inspectNode(node);

    if (symbol !== undefined) {
      options.pendingSymbols.push(symbol);
    }

    await options.inference.inspectNode(node, depth);

    await enqueueModuleExports(
      options.checker,
      node,
      options.pendingNodes,
      options.pendingSymbols,
      options.selectedExportNames
    );
  });
};

const inspectInitialPublicInterface =
  async function inspectInitialPublicInterface(
    program: Program,
    moduleSymbol: CompilerSymbol,
    entrypoint: SourceFile,
    reserveTraversalNode: () => void,
    selectedExportNames: ReadonlySet<string> | undefined
  ): Promise<DeclarationReferenceAuthority> {
    const { checker } = program.getProject();

    const authority = new DeclarationReferenceAuthority(
      checker,
      reserveTraversalNode
    );

    const inference = new InferredReferenceScanner(
      checker,
      authority,
      (depth) => {
        reserveDeclarationGraphNode(reserveTraversalNode, depth);
      }
    );

    const moduleExports = await checker.getExportsOfModule(moduleSymbol);

    const pendingSymbols =
      selectedExportNames === undefined
        ? [...moduleExports]
        : moduleExports.filter((symbol) =>
            selectedExportNames.has(symbol.name)
          );

    const pendingNodes: Node[] = [
      ...(selectedExportNames === undefined
        ? await selectPublicStatements(checker, entrypoint)
        : []),
      ...((await declarationsOf(moduleSymbol)) ?? []).filter(
        isModuleDeclaration
      ),
      entrypoint,
    ];

    const visitedSymbols = new Set<CompilerSymbol>();
    const visitedNodes = new Set<Node>();
    let pendingSymbolIndex = 0;
    let pendingNodeIndex = 0;

    /* oxlint-disable eslint/no-await-in-loop -- Each resolved declaration extends the pending authority graph. */
    while (
      pendingSymbolIndex < pendingSymbols.length ||
      pendingNodeIndex < pendingNodes.length
    ) {
      if (pendingSymbolIndex < pendingSymbols.length) {
        const pendingSymbol = pendingSymbols[pendingSymbolIndex];
        pendingSymbolIndex += 1;
        await enqueueSymbolDeclarations(
          checker,
          pendingSymbol,
          pendingSymbols,
          pendingNodes,
          visitedSymbols
        );
      }

      const root = pendingNodes[pendingNodeIndex];

      if (pendingNodeIndex < pendingNodes.length) {
        pendingNodeIndex += 1;
      }

      if (root === undefined || visitedNodes.has(root)) {
        continue;
      }

      visitedNodes.add(root);
      await scanPublicDeclaration({
        authority,
        checker,
        inference,
        pendingNodes,
        pendingSymbols,
        reserveTraversalNode,
        root,
        selectedExportNames,
      });
    }
    /* oxlint-enable eslint/no-await-in-loop */

    return authority;
  };

/** Loads the visible Node Declaration Provider when the selected declarations reference it. */
export const selectNodeDeclarationProgram =
  async function selectNodeDeclarationProgram(
    initialProgram: Program,
    initialModuleSymbol: CompilerSymbol,
    entrypoint: SourceFile,
    createProviderProgram: () => Promise<NodeProviderProgram | undefined>,
    reserveTraversalNode: () => void,
    selectedExportNames?: ReadonlySet<string>
  ): Promise<Program | undefined> {
    const inspectInitialPublicInterfaceResult =
      await inspectInitialPublicInterface(
        initialProgram,
        initialModuleSymbol,
        entrypoint,
        reserveTraversalNode,
        selectedExportNames
      );

    return await inspectInitialPublicInterfaceResult.selectProvider(
      createProviderProgram
    );
  };
