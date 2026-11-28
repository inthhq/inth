import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseAst } from 'vite';

interface AstNode {
	type: string;
	[key: string]: unknown;
}

interface ChunkInfo {
	file: string;
	ast: AstNode;
	localBindings: Set<string>;
	exportedNames: Set<string>;
	reExports: { specifier: string; imported: string; exported: string }[];
	starReExports: string[];
	relativeImports: {
		specifier: string;
		imported: string | '*';
		local: string;
	}[];
	namespaceObjects: Map<string, Set<string>>;
	localToExportedNamespace: Map<string, string>;
	errors: string[];
}

const JS_GLOBALS = new Set([
	'Array',
	'Boolean',
	'Date',
	'Error',
	'Function',
	'JSON',
	'Map',
	'Math',
	'Number',
	'Object',
	'Promise',
	'RegExp',
	'Set',
	'String',
	'Symbol',
	'WeakMap',
	'WeakSet',
	'globalThis',
	'undefined',
	'window',
	'document',
]);

const IGNORED_NAMESPACE_PROPS = new Set(['then', '__esModule', 'default']);

const isNode = (value: unknown): value is AstNode =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as { type?: unknown }).type === 'string';

const walk = (
	node: AstNode,
	visit: (current: AstNode) => boolean | undefined
): void => {
	if (visit(node) === false) {
		return;
	}
	for (const value of Object.values(node)) {
		if (Array.isArray(value)) {
			for (const item of value) {
				if (isNode(item)) {
					walk(item, visit);
				}
			}
		} else if (isNode(value)) {
			walk(value, visit);
		}
	}
};

const collectPatternNames = (pattern: unknown, target: Set<string>): void => {
	if (!isNode(pattern)) {
		return;
	}
	switch (pattern.type) {
		case 'Identifier':
			if (typeof pattern.name === 'string') {
				target.add(pattern.name);
			}
			break;
		case 'ObjectPattern':
			for (const prop of (pattern.properties as unknown[]) ?? []) {
				if (isNode(prop)) {
					collectPatternNames(
						prop.type === 'RestElement' ? prop.argument : prop.value,
						target
					);
				}
			}
			break;
		case 'ArrayPattern':
			for (const el of (pattern.elements as unknown[]) ?? []) {
				collectPatternNames(el, target);
			}
			break;
		case 'AssignmentPattern':
			collectPatternNames(pattern.left, target);
			break;
		case 'RestElement':
			collectPatternNames(pattern.argument, target);
			break;
		default:
			break;
	}
};

const propKeyName = (key: unknown): string | null => {
	if (!isNode(key)) {
		return null;
	}
	if (key.type === 'Identifier' && typeof key.name === 'string') {
		return key.name;
	}
	if (key.type === 'Literal' && typeof key.value === 'string') {
		return key.value;
	}
	return null;
};

const unwrapGetterBody = (node: unknown): AstNode | null => {
	if (!isNode(node)) {
		return null;
	}
	if (node.type === 'ArrowFunctionExpression') {
		const { body } = node;
		if (!isNode(body)) {
			return null;
		}
		if (body.type === 'BlockStatement') {
			for (const stmt of (body.body as unknown[]) ?? []) {
				if (
					isNode(stmt) &&
					stmt.type === 'ReturnStatement' &&
					isNode(stmt.argument)
				) {
					return stmt.argument;
				}
			}
			return null;
		}
		return body;
	}
	if (node.type === 'FunctionExpression' && isNode(node.body)) {
		for (const stmt of (node.body.body as unknown[]) ?? []) {
			if (
				isNode(stmt) &&
				stmt.type === 'ReturnStatement' &&
				isNode(stmt.argument)
			) {
				return stmt.argument;
			}
		}
	}
	return null;
};

const isWebpackDefineCall = (node: AstNode): boolean => {
	if (node.type !== 'CallExpression') {
		return false;
	}
	const { callee } = node;
	return (
		isNode(callee) &&
		callee.type === 'MemberExpression' &&
		callee.computed === false &&
		isNode(callee.object) &&
		callee.object.type === 'Identifier' &&
		callee.object.name === '__webpack_require__' &&
		isNode(callee.property) &&
		callee.property.type === 'Identifier' &&
		callee.property.name === 'd'
	);
};

const isRelativeSpecifier = (specifier: string): boolean =>
	specifier.startsWith('./') || specifier.startsWith('../');

const sourceValue = (node: AstNode): string | null =>
	isNode(node.source) && typeof node.source.value === 'string'
		? node.source.value
		: null;

const collectImportStatement = (
	stmt: AstNode,
	localBindings: Set<string>,
	relativeImports: ChunkInfo['relativeImports']
): void => {
	const specifier = sourceValue(stmt) ?? '';
	const isRelative = isRelativeSpecifier(specifier);
	for (const spec of (stmt.specifiers as unknown[]) ?? []) {
		if (
			!isNode(spec) ||
			!isNode(spec.local) ||
			typeof spec.local.name !== 'string'
		) {
			continue;
		}
		const local = spec.local.name;
		localBindings.add(local);
		if (!isRelative) {
			continue;
		}
		if (spec.type === 'ImportDefaultSpecifier') {
			relativeImports.push({ imported: 'default', local, specifier });
		} else if (spec.type === 'ImportNamespaceSpecifier') {
			relativeImports.push({ imported: '*', local, specifier });
		} else if (spec.type === 'ImportSpecifier') {
			const imported = propKeyName(spec.imported) ?? local;
			relativeImports.push({ imported, local, specifier });
		}
	}
};

const collectExportNamedStatement = (
	stmt: AstNode,
	recordDecl: (decl: unknown, exported: boolean) => void,
	exportedNames: Set<string>,
	reExports: ChunkInfo['reExports'],
	localExportRefs: { local: string; exported: string }[]
): void => {
	const specifier = sourceValue(stmt);
	const isRelative = specifier !== null && isRelativeSpecifier(specifier);
	if (stmt.declaration) {
		recordDecl(stmt.declaration, true);
	}
	for (const spec of (stmt.specifiers as unknown[]) ?? []) {
		if (!isNode(spec)) {
			continue;
		}
		const local = propKeyName(spec.local);
		const exported = propKeyName(spec.exported);
		if (!(local && exported)) {
			continue;
		}
		exportedNames.add(exported);
		if (isRelative) {
			reExports.push({ exported, imported: local, specifier });
		} else if (specifier === null) {
			localExportRefs.push({ exported, local });
		}
	}
};

const collectWebpackDefines = (
	ast: AstNode,
	namespaceObjects: Map<string, Set<string>>,
	webpackGetters: { nsName: string; propName: string; body: AstNode }[]
): void => {
	walk(ast, (node) => {
		if (!isWebpackDefineCall(node)) {
			return undefined;
		}
		const [nsArg, defArg] = (node.arguments as unknown[]) ?? [];
		if (
			!isNode(nsArg) ||
			nsArg.type !== 'Identifier' ||
			typeof nsArg.name !== 'string' ||
			!isNode(defArg) ||
			defArg.type !== 'ObjectExpression'
		) {
			return undefined;
		}
		const props = namespaceObjects.get(nsArg.name) ?? new Set<string>();
		namespaceObjects.set(nsArg.name, props);
		for (const prop of (defArg.properties as unknown[]) ?? []) {
			if (!isNode(prop) || prop.type !== 'Property') {
				continue;
			}
			const propName = propKeyName(prop.key);
			if (!propName) {
				continue;
			}
			props.add(propName);
			const body = unwrapGetterBody(prop.value);
			if (body) {
				webpackGetters.push({ body, nsName: nsArg.name, propName });
			}
		}
		return undefined;
	});
};

const parseChunk = (filePath: string, code: string): ChunkInfo => {
	const ast = parseAst(code) as unknown as AstNode;
	const localBindings = new Set<string>();
	const exportedNames = new Set<string>();
	const reExports: ChunkInfo['reExports'] = [];
	const starReExports: string[] = [];
	const relativeImports: ChunkInfo['relativeImports'] = [];
	const namespaceObjects = new Map<string, Set<string>>();
	const localToExportedNamespace = new Map<string, string>();
	const errors: string[] = [];
	const localExportRefs: { local: string; exported: string }[] = [];
	const webpackGetters: {
		nsName: string;
		propName: string;
		body: AstNode;
	}[] = [];

	const recordDecl = (decl: unknown, exported: boolean): void => {
		if (!isNode(decl)) {
			return;
		}
		if (decl.type === 'VariableDeclaration') {
			for (const d of (decl.declarations as unknown[]) ?? []) {
				if (isNode(d)) {
					const names = new Set<string>();
					collectPatternNames(d.id, names);
					for (const name of names) {
						localBindings.add(name);
						if (exported) {
							exportedNames.add(name);
						}
					}
				}
			}
		} else if (
			(decl.type === 'FunctionDeclaration' ||
				decl.type === 'ClassDeclaration') &&
			isNode(decl.id) &&
			typeof decl.id.name === 'string'
		) {
			localBindings.add(decl.id.name);
			if (exported) {
				exportedNames.add(decl.id.name);
			}
		}
	};

	for (const stmt of (ast.body as unknown[]) ?? []) {
		if (!isNode(stmt)) {
			continue;
		}
		if (stmt.type === 'ImportDeclaration') {
			collectImportStatement(stmt, localBindings, relativeImports);
		} else if (stmt.type === 'ExportNamedDeclaration') {
			collectExportNamedStatement(
				stmt,
				recordDecl,
				exportedNames,
				reExports,
				localExportRefs
			);
		} else if (stmt.type === 'ExportDefaultDeclaration') {
			exportedNames.add('default');
			recordDecl(stmt.declaration, false);
		} else if (stmt.type === 'ExportAllDeclaration') {
			const specifier = sourceValue(stmt) ?? '';
			const exported = propKeyName(stmt.exported);
			if (exported) {
				exportedNames.add(exported);
			} else if (isRelativeSpecifier(specifier)) {
				starReExports.push(specifier);
			}
		} else {
			recordDecl(stmt, false);
		}
	}

	collectWebpackDefines(ast, namespaceObjects, webpackGetters);

	for (const ref of localExportRefs) {
		if (!localBindings.has(ref.local) && !JS_GLOBALS.has(ref.local)) {
			errors.push(
				`${filePath}: export \`${ref.exported}\` references undeclared identifier \`${ref.local}\``
			);
		}
		if (namespaceObjects.has(ref.local)) {
			localToExportedNamespace.set(ref.exported, ref.local);
		}
	}

	for (const getter of webpackGetters) {
		if (
			getter.body.type === 'Identifier' &&
			typeof getter.body.name === 'string' &&
			!localBindings.has(getter.body.name) &&
			!JS_GLOBALS.has(getter.body.name)
		) {
			errors.push(
				`${filePath}: namespace \`${getter.nsName}.${getter.propName}\` references undeclared identifier \`${getter.body.name}\``
			);
		}
	}

	return {
		ast,
		errors,
		exportedNames,
		file: filePath,
		localBindings,
		localToExportedNamespace,
		namespaceObjects,
		reExports,
		relativeImports,
		starReExports,
	};
};

const resolveRelative = (fromFile: string, specifier: string): string =>
	resolve(dirname(fromFile), specifier);

const IIFE_BUNDLE = /^inth(?:\.[^.]+)?\.js$/u;

const isDynamicImportThenCall = (node: AstNode): boolean =>
	node.type === 'CallExpression' &&
	isNode(node.callee) &&
	node.callee.type === 'MemberExpression' &&
	node.callee.computed === false &&
	isNode(node.callee.property) &&
	node.callee.property.type === 'Identifier' &&
	node.callee.property.name === 'then' &&
	isNode(node.callee.object) &&
	node.callee.object.type === 'ImportExpression';

const matchDynamicImportThen = (
	node: AstNode
): { body: AstNode | null; paramName: string; specifier: string } | null => {
	if (!isDynamicImportThenCall(node)) {
		return null;
	}
	const callee = node.callee as AstNode;
	const importExpr = callee.object as AstNode;
	const src = importExpr.source;
	const [onFulfilled] = (node.arguments as unknown[]) ?? [];
	if (
		!isNode(src) ||
		src.type !== 'Literal' ||
		typeof src.value !== 'string' ||
		!isRelativeSpecifier(src.value) ||
		!isNode(onFulfilled) ||
		(onFulfilled.type !== 'ArrowFunctionExpression' &&
			onFulfilled.type !== 'FunctionExpression')
	) {
		return null;
	}
	const [param] = (onFulfilled.params as unknown[]) ?? [];
	if (
		!isNode(param) ||
		param.type !== 'Identifier' ||
		typeof param.name !== 'string'
	) {
		return null;
	}
	return {
		body: isNode(onFulfilled.body) ? onFulfilled.body : null,
		paramName: param.name,
		specifier: src.value,
	};
};

const matchStaticMemberRead = (
	node: AstNode
): { objName: string; propName: string } | null => {
	if (
		node.type !== 'MemberExpression' ||
		node.computed !== false ||
		!isNode(node.object) ||
		node.object.type !== 'Identifier' ||
		typeof node.object.name !== 'string' ||
		!isNode(node.property) ||
		node.property.type !== 'Identifier' ||
		typeof node.property.name !== 'string'
	) {
		return null;
	}
	return { objName: node.object.name, propName: node.property.name };
};

/**
 * Verify every ESM chunk in `distDir` so no relative import, re-export, or
 * namespace property read fails to resolve at runtime.
 */
export const verifyDistChunks = function verifyDistChunks(
	distDir: string
): string[] {
	const absDir = resolve(distDir);
	const files = readdirSync(absDir)
		.filter((name) => name.endsWith('.js') && !IIFE_BUNDLE.test(name))
		.map((name) => join(absDir, name));

	const chunks = new Map<string, ChunkInfo>();
	for (const file of files) {
		const code = readFileSync(file, 'utf8');
		chunks.set(file, parseChunk(file, code));
	}

	const resolvedExportsCache = new Map<string, Set<string>>();
	const resolveExports = (
		file: string,
		seen = new Set<string>()
	): Set<string> => {
		const cached = resolvedExportsCache.get(file);
		if (cached) {
			return cached;
		}
		const out = new Set<string>();
		const info = chunks.get(file);
		if (!info || seen.has(file)) {
			return out;
		}
		seen.add(file);
		for (const name of info.exportedNames) {
			out.add(name);
		}
		for (const star of info.starReExports) {
			const target = resolveRelative(file, star);
			for (const name of resolveExports(target, seen)) {
				if (name !== 'default') {
					out.add(name);
				}
			}
		}
		resolvedExportsCache.set(file, out);
		return out;
	};

	const errors: string[] = [];

	for (const [file, info] of chunks) {
		errors.push(...info.errors);

		const namespaceImportTargets = new Map<string, string>();
		const importedNamespaceObjectProps = new Map<
			string,
			{ sourceFile: string; nsName: string; props: Set<string> }
		>();

		for (const imp of info.relativeImports) {
			const target = resolveRelative(file, imp.specifier);
			const targetInfo = chunks.get(target);
			if (!targetInfo) {
				errors.push(
					`${file}: relative import \`${imp.specifier}\` does not exist`
				);
				continue;
			}
			if (imp.imported === '*') {
				namespaceImportTargets.set(imp.local, target);
				continue;
			}
			const targetExports = resolveExports(target);
			if (!targetExports.has(imp.imported)) {
				errors.push(
					`${file}: imported name \`${imp.imported}\` is not exported by \`${imp.specifier}\``
				);
				continue;
			}
			const localNsName = targetInfo.localToExportedNamespace.get(imp.imported);
			const nsProps = localNsName
				? targetInfo.namespaceObjects.get(localNsName)
				: targetInfo.namespaceObjects.get(imp.imported);
			if (nsProps) {
				importedNamespaceObjectProps.set(imp.local, {
					nsName: imp.imported,
					props: nsProps,
					sourceFile: imp.specifier,
				});
			}
		}

		for (const re of info.reExports) {
			const target = resolveRelative(file, re.specifier);
			if (!chunks.has(target)) {
				errors.push(
					`${file}: re-export source \`${re.specifier}\` does not exist`
				);
				continue;
			}
			const targetExports = resolveExports(target);
			if (!targetExports.has(re.imported)) {
				errors.push(
					`${file}: re-exported name \`${re.imported}\` is not exported by \`${re.specifier}\``
				);
			}
		}

		const dynamicTargets = new Map<string, string>();
		const checkMemberRead = (objName: string, propName: string): void => {
			if (IGNORED_NAMESPACE_PROPS.has(propName)) {
				return;
			}
			const nsTarget =
				dynamicTargets.get(objName) ?? namespaceImportTargets.get(objName);
			if (nsTarget) {
				const targetExports = resolveExports(nsTarget);
				if (!targetExports.has(propName)) {
					errors.push(
						`${file}: namespace read \`${objName}.${propName}\` is not exported by \`${nsTarget}\``
					);
				}
				return;
			}
			const importedNs = importedNamespaceObjectProps.get(objName);
			if (importedNs && !importedNs.props.has(propName)) {
				errors.push(
					`${file}: namespace object read \`${objName}.${propName}\` is not defined on \`${importedNs.nsName}\` from \`${importedNs.sourceFile}\``
				);
			}
			const localNs = info.namespaceObjects.get(objName);
			if (localNs && !localNs.has(propName)) {
				errors.push(
					`${file}: local namespace read \`${objName}.${propName}\` is not defined on \`${objName}\``
				);
			}
		};
		const visitReads = (node: AstNode): boolean | undefined => {
			const dynamic = matchDynamicImportThen(node);
			if (dynamic) {
				const target = resolveRelative(file, dynamic.specifier);
				if (!chunks.has(target)) {
					errors.push(
						`${file}: dynamic import \`${dynamic.specifier}\` does not exist`
					);
				} else if (dynamic.body) {
					dynamicTargets.set(dynamic.paramName, target);
					walk(dynamic.body, visitReads);
					dynamicTargets.delete(dynamic.paramName);
					return false;
				}
			}
			const member = matchStaticMemberRead(node);
			if (member) {
				checkMemberRead(member.objName, member.propName);
			}
			return undefined;
		};
		walk(info.ast, visitReads);
	}

	return errors;
};

const isDirectRun =
	process.argv[1] !== undefined &&
	resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
	const targetDir =
		process.argv[2] ??
		resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
	const failures = verifyDistChunks(targetDir);
	if (failures.length > 0) {
		console.error(
			`Found ${failures.length} unresolved dist chunk reference(s):`
		);
		for (const failure of failures) {
			console.error(`  - ${failure}`);
		}
		process.exitCode = 1;
	}
}
