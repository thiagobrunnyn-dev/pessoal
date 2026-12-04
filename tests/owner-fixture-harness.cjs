// Test-only configuration reader. No production identities or credentials.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const file=path.resolve(__dirname,'../lib/owner-access.ts'),source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
let ownerId;
function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(source)==='SITE_OWNER_ID'&&node.initializer&&ts.isStringLiteral(node.initializer))ownerId=node.initializer.text;ts.forEachChild(node,visit);}
visit(source);
if(typeof ownerId!=='string'||!ownerId)throw Error('Configure the public owner principal before running its fixtures');
module.exports={ownerId};
