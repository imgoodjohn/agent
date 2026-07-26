import axios from 'axios';
import { logger } from '../../utils/logger';
import prisma from '../../config/database';
import { writeFile, mkdir } from 'fs/promises';
import { join, basename } from 'path';

interface WhatsAppMediaResponse {
  url: string;
  mime_type: string;
  sha256: string;
  file_size: number;
  id: string;
}

export class WhatsAppMediaService {
  // 获取 WhatsApp 访问令牌（每次都从数据库读取，避免 token 更新后仍用旧缓存）
  async getAccessToken(): Promise<string> {
    const config = await prisma.integrationConfig.findFirst({
      where: { isActive: true },
    });

    if (!config?.whatsappAccessToken) {
      throw new Error('WhatsApp access token not configured');
    }

    return config.whatsappAccessToken;
  }

  // 获取媒体文件元数据（包含下载URL）
  async getMediaMetadata(mediaId: string): Promise<WhatsAppMediaResponse> {
    const accessToken = await this.getAccessToken();
    const apiVersion = process.env.WHATSAPP_API_VERSION || 'v21.0';

    try {
      const response = await axios.get(
        `https://graph.facebook.com/${apiVersion}/${mediaId}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      logger.info('Media metadata retrieved', { mediaId, mimeType: response.data.mime_type });
      return response.data;
    } catch (error: any) {
      logger.error('Failed to get media metadata', {
        error: error.message,
        mediaId,
        status: error.response?.status,
      });
      throw new Error(`Failed to get media metadata: ${error.message}`);
    }
  }

  // 下载媒体文件
  async downloadMedia(mediaUrl: string): Promise<Buffer> {
    const accessToken = await this.getAccessToken();

    try {
      const response = await axios.get(mediaUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        responseType: 'arraybuffer',
        timeout: 60000,
      });

      logger.info('Media downloaded', { size: response.data.length });
      return Buffer.from(response.data);
    } catch (error: any) {
      logger.error('Failed to download media', {
        error: error.message,
        status: error.response?.status,
      });
      throw new Error(`Failed to download media: ${error.message}`);
    }
  }

  // 保存音频文件到本地（供客服播放）
  async saveAudioFile(buffer: Buffer, fileName: string): Promise<string> {
    const audioDir = join(process.cwd(), 'uploads', 'audio');
    const safeFileName = basename(fileName).replace(/[^\w.\-]+/g, '_') || 'audio';

    try {
      await mkdir(audioDir, { recursive: true });
      const filePath = join(audioDir, safeFileName);
      await writeFile(filePath, buffer);

      // 返回可访问的URL
      const audioUrl = `/uploads/audio/${safeFileName}`;
      logger.info('Audio file saved', { filePath, audioUrl });

      return audioUrl;
    } catch (error: any) {
      logger.error('Failed to save audio file', { error: error.message });
      throw new Error(`Failed to save audio file: ${error.message}`);
    }
  }

  // 保存图片文件到本地
  async saveImageFile(buffer: Buffer, fileName: string): Promise<string> {
    const imageDir = join(process.cwd(), 'uploads', 'images');
    const safeFileName = basename(fileName).replace(/[^\w.\-]+/g, '_') || 'image';

    try {
      await mkdir(imageDir, { recursive: true });
      const filePath = join(imageDir, safeFileName);
      await writeFile(filePath, buffer);

      const imageUrl = `/uploads/images/${safeFileName}`;
      logger.info('Image file saved', { filePath, imageUrl });

      return imageUrl;
    } catch (error: any) {
      logger.error('Failed to save image file', { error: error.message });
      throw new Error(`Failed to save image file: ${error.message}`);
    }
  }

  // 完整流程：从 WhatsApp webhook 获取音频
  async processWhatsAppAudio(mediaId: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    audioUrl: string;
  }> {
    logger.info('Processing WhatsApp audio', { mediaId });

    // 1. 获取媒体元数据（包含下载URL，有效期5分钟）
    const metadata = await this.getMediaMetadata(mediaId);

    // 2. 下载音频文件
    const buffer = await this.downloadMedia(metadata.url);

    // 3. 保存到本地供客服播放
    const timestamp = Date.now();
    const extension = metadata.mime_type.split('/')[1] || 'ogg';
    const fileName = `${mediaId}_${timestamp}.${extension}`;
    const audioUrl = await this.saveAudioFile(buffer, fileName);

    return {
      buffer,
      mimeType: metadata.mime_type,
      audioUrl,
    };
  }

  // 完整流程：从 WhatsApp webhook 获取图片
  async processWhatsAppImage(mediaId: string): Promise<{
    buffer: Buffer;
    mimeType: string;
    imageUrl: string;
  }> {
    logger.info('Processing WhatsApp image', { mediaId });

    const metadata = await this.getMediaMetadata(mediaId);
    const buffer = await this.downloadMedia(metadata.url);

    const timestamp = Date.now();
    const extension = metadata.mime_type.split('/')[1] || 'jpg';
    const fileName = `${mediaId}_${timestamp}.${extension}`;
    const imageUrl = await this.saveImageFile(buffer, fileName);

    return {
      buffer,
      mimeType: metadata.mime_type,
      imageUrl,
    };
  }
}
