import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import * as orderController from '../controllers/order.controller';

const router = Router();

// All routes require authentication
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
