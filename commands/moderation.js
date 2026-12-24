const {SlashCommandBuilder,PermissionFlagsBits}=require("discord.js");
const {embed,has,deny}=require("../utils/command");
async function act(ctx,kind,target,amount,reason){
 const member=ctx.member, guild=ctx.guild, user=ctx.user||ctx.author;
 const perms={ban:"BanMembers",unban:"BanMembers",kick:"KickMembers",timeout:"ModerateMembers",untimeout:"ModerateMembers",warn:"ModerateMembers",purge:"ManageMessages",slowmode:"ManageChannels",lock:"ManageChannels",unlock:"ManageChannels",nick:"ManageNicknames",roleadd:"ManageRoles",roleremove:"ManageRoles",voicekick:"MoveMembers"};
 if(!has(member,perms[kind]||"ManageGuild"))return deny(ctx,`You need ${perms[kind]||"Manage Server"} permission.`);
 reason=reason||`Action by ${user.tag||user.username}`;
 const isOwner=user.id===guild.ownerId, top=member.roles.highest;
 if(["ban","kick","timeout","untimeout","warn","nick","roleadd","roleremove"].includes(kind)){
  if(!target)return ctx.reply("Mention a member of this server.");
  if(!isOwner&&target.id!==user.id&&(target.id===guild.ownerId||top.comparePositionTo(target.roles.highest)<=0))return deny(ctx,"That member's role is equal to or above yours.");
 }
 if(kind==="roleadd"||kind==="roleremove"){
  if(!amount?.id)return ctx.reply("Mention a role.");
  if(!isOwner&&top.comparePositionTo(amount)<=0)return deny(ctx,"That role is equal to or above yours.");
 }
 try{
 switch(kind){
 case "ban": await guild.members.ban(target,{reason,deleteMessageSeconds:0}); return ctx.reply({embeds:[embed("Member banned",`${target.tag||target.user?.tag||target.id}\nReason: ${reason}`)]});
 case "kick": await target.kick(reason); return ctx.reply({embeds:[embed("Member kicked",`${target.user.tag}\nReason: ${reason}`)]});
 case "timeout": await target.timeout(Number(amount)*60000,reason); return ctx.reply({embeds:[embed("Member timed out",`${target.user.tag} for ${amount} minute(s).`)]});
 case "untimeout": await target.timeout(null,reason); return ctx.reply({embeds:[embed("Timeout removed",target.user.tag)]});
 case "warn": return ctx.reply({embeds:[embed("Warning issued",`${target.user.tag}\nReason: ${reason}`)]});
 case "purge": {let n=Math.max(1,Math.min(100,Number(amount)||10));let msgs=await ctx.channel.bulkDelete(n,true);return ctx.reply({embeds:[embed("Messages cleared",`Deleted ${msgs.size} message(s).`)],ephemeral:!!ctx.isChatInputCommand?.()});}
 case "slowmode": await ctx.channel.setRateLimitPerUser(Math.max(0,Math.min(21600,Number(amount)||0)));return ctx.reply({embeds:[embed("Slowmode updated",`${amount} seconds`)]});
 case "lock": await ctx.channel.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:false});return ctx.reply({embeds:[embed("Channel locked","Members can no longer send messages here.") ]});
 case "unlock": await ctx.channel.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:null});return ctx.reply({embeds:[embed("Channel unlocked","Channel permissions restored.") ]});
 case "nick": await target.setNickname(reason==="Action by "+(user.tag||user.username)?null:reason);return ctx.reply({embeds:[embed("Nickname updated",target.user.tag)]});
 case "roleadd": await target.roles.add(amount);return ctx.reply({embeds:[embed("Role added",`${amount} → ${target.user.tag}`)]});
 case "roleremove": await target.roles.remove(amount);return ctx.reply({embeds:[embed("Role removed",`${amount} → ${target.user.tag}`)]});
 case "unban": await guild.members.unban(target,reason);return ctx.reply({embeds:[embed("User unbanned",target)]});
 default:return ctx.reply("Unknown moderation action.");
 }
 }catch(e){console.error(e);return ctx.reply({content:"❌ Action failed. Check bot permissions and role hierarchy.",ephemeral:!!ctx.isChatInputCommand?.()});}
}
const specs=[
 ["ban","ban","Ban a member",true],["kick","kick","Kick a member",true],["timeout","timeout","Timeout a member",true],["untimeout","untimeout","Remove member timeout",true],["warn","warn","Warn a member",true],
 ["purge","purge","Bulk delete recent messages",false],["slowmode","slowmode","Set channel slowmode",false],["lock","lock","Lock this channel",false],["unlock","unlock","Unlock this channel",false],["nick","nick","Change member nickname",true],["roleadd","role-add","Add a role to a member",true],["roleremove","role-remove","Remove a role from a member",true],["unban","unban","Unban by user ID",false]
];
const commands=specs.map(([kind,name])=>({name,aliases:[],execute:async(m,a)=>{let t=m.mentions.members.first(),amount=kind==="purge"||kind==="slowmode"?a[0]:a[1],reason=a.slice(["purge","slowmode","unban"].includes(kind)?1:["timeout","roleadd","roleremove"].includes(kind)?2:1).join(" ");if(kind==="unban")t=a[0];if(kind==="roleadd"||kind==="roleremove")amount=m.mentions.roles.first();return act(m,kind,t,amount,reason);}}));
const slash=specs.map(([kind,name,desc,target])=>{let b=new SlashCommandBuilder().setName(name).setDescription(desc);if(kind==="unban")b.addStringOption(o=>o.setName("user").setDescription("User ID").setRequired(true));if(target)b.addUserOption(o=>o.setName("user").setDescription("Target member").setRequired(true));if(["purge","slowmode","timeout"].includes(kind))b.addIntegerOption(o=>o.setName("amount").setDescription("Count/minutes/seconds").setRequired(true));if(["roleadd","roleremove"].includes(kind))b.addRoleOption(o=>o.setName("role").setDescription("Role").setRequired(true));b.addStringOption(o=>o.setName("reason").setDescription("Reason").setRequired(false));return b.toJSON();});
const handlers=Object.fromEntries(specs.map(([kind,name,,target])=>[name,i=>act(i,kind,target?i.options.getMember("user"):i.options.getString("user"),i.options.getInteger("amount")||i.options.getRole("role"),i.options.getString("reason"))]));
module.exports={commands,slash,handlers};
