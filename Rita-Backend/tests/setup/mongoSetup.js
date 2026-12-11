import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import User from "../../src/models/modelUser.js";
import Organization from "../../src/models/modelOrganization.js";
import Membership from "../../src/models/modelMembership.js";
import Session from "../../src/models/modelSession.js";
import Invitation from "../../src/models/modelInvitation.js";
import ActivityLog from "../../src/models/modelActivityLog.js";
import Business from "../../src/models/modelBusiness.js";
import Fact from "../../src/models/modelFact.js";
import Product from "../../src/models/modelProduct.js";
import MarketingChannel from "../../src/models/modelMarketingChannel.js";
import CostItem from "../../src/models/modelCostItem.js";
import Playbook from "../../src/models/modelPlaybook.js";
import Computation from "../../src/models/modelComputation.js";
import Conversation from "../../src/models/modelConversation.js";
import Message from "../../src/models/modelMessage.js";
import FileRecord from "../../src/models/modelFile.js";
import Job from "../../src/models/modelJob.js";
import DatasetAnalysis from "../../src/models/modelDatasetAnalysis.js";
import ActionPlan from "../../src/models/modelActionPlan.js";
import CheckIn from "../../src/models/modelCheckIn.js";
import DecisionLog from "../../src/models/modelDecisionLog.js";
import Report from "../../src/models/modelReport.js";
import ReviewQueueItem from "../../src/models/modelReviewQueueItem.js";
import Notification from "../../src/models/modelNotification.js";
import MarketSignal from "../../src/models/modelMarketSignal.js";
import Subscription from "../../src/models/modelSubscription.js";
import Payment from "../../src/models/modelPayment.js";
import DataRequest from "../../src/models/modelDataRequest.js";

let replSet = null;

export const startTestDb = async () => {
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const uri = replSet.getUri();
  await mongoose.connect(uri);

  await Promise.all([
    User.syncIndexes(),
    Organization.syncIndexes(),
    Membership.syncIndexes(),
    Session.syncIndexes(),
    Invitation.syncIndexes(),
    ActivityLog.syncIndexes(),
    Business.syncIndexes(),
    Fact.syncIndexes(),
    Product.syncIndexes(),
    MarketingChannel.syncIndexes(),
    CostItem.syncIndexes(),
    Playbook.syncIndexes(),
    Computation.syncIndexes(),
    Conversation.syncIndexes(),
    Message.syncIndexes(),
    FileRecord.syncIndexes(),
    Job.syncIndexes(),
    DatasetAnalysis.syncIndexes(),
    ActionPlan.syncIndexes(),
    CheckIn.syncIndexes(),
    DecisionLog.syncIndexes(),
    Report.syncIndexes(),
    ReviewQueueItem.syncIndexes(),
    Notification.syncIndexes(),
    MarketSignal.syncIndexes(),
    Subscription.syncIndexes(),
    Payment.syncIndexes(),
    DataRequest.syncIndexes(),
  ]);

  return uri;
};

export const clearDatabase = async () => {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
};

export const stopTestDb = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
};
