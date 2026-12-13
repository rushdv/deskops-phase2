import { Router } from 'express';
import { receiveInboundEmail } from '../controllers/webhook.controller.js';

const router = Router();

router.post('/inbound-email', receiveInboundEmail);

export default router;
