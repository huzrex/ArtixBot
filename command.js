const {EmbedBuilder}=require("discord.js");
const store=require("./storage");
function embed(title,description,color=0x8B5CF6){return new EmbedBuilder().setColor(color).setTitle(`Artix • ${title}`).setDescription(description).setTimestamp();}
function has(member,perm){return member?.permissions?.has(perm)||member?.permissions?.has("Administrator");}
function botOwner(id){return id===process.env.BOT_OWNER_ID||(store.read("extraowners",{}).owners||[]).includes(id);}
async function deny(ctx,msg="You don't have permission to use this command."){return ctx.reply({content:"❌ "+msg,ephemeral:!!ctx.isChatInputCommand?.()});}
module.exports={embed,store,has,botOwner,deny};
