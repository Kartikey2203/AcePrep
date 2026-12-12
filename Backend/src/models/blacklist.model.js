const mongoose=require("mongoose")

const blacklistTokenSchema=new mongoose.Schema({
    token:{
        type:String,
        required:[true,"Token is required"]
    }
},
  {
    timestamps:true
  })

// Index token for O(log N) lookup on every authenticated request in authMiddleware
blacklistTokenSchema.index({ token: 1 });

// TTL index automatically removes blacklisted tokens after 24h (max JWT lifetime),
// preventing unbounded collection growth after logouts.
blacklistTokenSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 });

module.exports=mongoose.model("BlacklistToken",blacklistTokenSchema)