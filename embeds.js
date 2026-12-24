const {EmbedBuilder}=require("discord.js");
const purple=0x8B5CF6;
function make(title,description,color=purple){return new EmbedBuilder().setColor(color).setTitle(`Artix • ${title}`).setDescription(description).setTimestamp();}
module.exports={make,purple};
