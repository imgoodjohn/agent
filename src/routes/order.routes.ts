import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as orderController from '../controllers/order.controller';

const router = Router();

// POST /api/orders/callback - 外部订单系统状态回调（secret 鉴权，无需 JWT）
router.post('/callback', orderController.handleExternalCallback);

// All other routes require authentication
router.use(authenticate);

// GET /api/orders - List orders with pagination
router.get('/', orderController.listOrders);

// GET /api/orders/history/:customerId - Get customer order history (must be before /:id)
router.get('/history/:customerId', orderController.getOrderHistoryByCustomer);

// GET /api/orders/:id - Get order by ID
router.get('/:id', orderController.getOrderById);

// POST /api/orders - Create a new order
router.post('/', orderController.createOrder);

// PATCH /api/orders/:id/status - Update order status
router.patch('/:id/status', orderController.updateOrderStatus);

export default router;
