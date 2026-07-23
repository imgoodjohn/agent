import axios from 'axios'
import { useAuthStore } from '../store/authStore'

const apiClient = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

// 请求拦截器：添加 token
apiClient.interceptors.request.use(
  (config) => {
    const { token } = useAuthStore.getState()
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => {
    return Promise.reject(error)
  }
)

// 响应拦截器：直接返回 response.data，并处理 401
apiClient.interceptors.response.use(
  (response) => response.data,
  (error) => {
    if (error.response?.status === 401) {
      useAuthStore.getState().logout()
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

const api = {
  get: (url: string, config?: any): Promise<any> => apiClient.get(url, config),
  post: (url: string, data?: any, config?: any): Promise<any> => apiClient.post(url, data, config),
  put: (url: string, data?: any, config?: any): Promise<any> => apiClient.put(url, data, config),
  patch: (url: string, data?: any, config?: any): Promise<any> => apiClient.patch(url, data, config),
  delete: (url: string, config?: any): Promise<any> => apiClient.delete(url, config),
}

export default api
