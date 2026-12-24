const {botOwner}=require("./command");
module.exports={isBotOwner:botOwner,isAdmin:m=>m?.permissions?.has("Administrator"),canModerate:m=>m?.permissions?.has("ManageMessages")||m?.permissions?.has("Administrator")};
