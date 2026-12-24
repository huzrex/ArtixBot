const fs=require("fs"), path=require("path");
const dir=path.join(__dirname,"..","data");
if(!fs.existsSync(dir)) fs.mkdirSync(dir,{recursive:true});
function read(name,fallback={}){try{return JSON.parse(fs.readFileSync(path.join(dir,name+".json"),"utf8"));}catch{return fallback;}}
function write(name,data){fs.writeFileSync(path.join(dir,name+".json"),JSON.stringify(data,null,2));}
module.exports={read,write};
