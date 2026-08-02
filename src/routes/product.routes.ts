import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth';
import * as productController from '../controllers/product.controller';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// All routes require authentication
router.use(authenticate);

// GET /api/products/tags - List unique product tags
router.get('/tags', productController.getProductTags);

// GET /api/products/search - Search for products
router.get('/search', productController.searchProducts);

// GET /api/products/template - Download product import template
router.get('/template', productController.downloadProductTemplate);

// POST /api/products/import - Import products from CSV
router.post('/import', upload.single('file'), productController.importProducts);

// GET /api/products - List all products
router.get('/', productController.listProducts);

// POST /api/products - Create a new product
router.post('/', productController.createProduct);

// GET /api/products/:id - Get product by ID
router.get('/:id', productController.getProductById);

// PUT /api/products/:id - Update product
router.put('/:id', productController.updateProduct);

// DELETE /api/products/:id - Delete product
router.delete('/:id', productController.deleteProduct);

export default router;
