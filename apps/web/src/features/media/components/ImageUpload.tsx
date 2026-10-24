'use client';

import { useState, useRef } from 'react';
import { ImagePlus, X, Loader2 } from 'lucide-react';
import { mediaService } from '../services/media.service';
import { toast } from 'sonner';

// Must match the server's upload whitelist (jpg/jpeg/png/webp/gif, max 5 MB)
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

interface ImageUploadProps {
    value: string[];
    onChange: (urls: string[]) => void;
    onRemove: (url: string) => void;
}

export function ImageUpload({ value, onChange, onRemove }: ImageUploadProps) {
    const [isUploading, setIsUploading] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const resetInput = () => {
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        const validFiles = files.filter((file) => {
            if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
                toast.error(`"${file.name}" không được hỗ trợ. Chỉ chấp nhận ảnh JPG, PNG, WEBP hoặc GIF.`);
                return false;
            }
            if (file.size > MAX_IMAGE_SIZE) {
                toast.error(`"${file.name}" vượt quá dung lượng tối đa 5 MB.`);
                return false;
            }
            return true;
        });

        if (validFiles.length === 0) {
            resetInput();
            return;
        }

        const uploadedUrls: string[] = [];
        try {
            setIsUploading(true);

            for (const file of validFiles) {
                const response = await mediaService.upload(file);
                uploadedUrls.push(response.data.url);
            }

            onChange([...value, ...uploadedUrls]);
            toast.success('Đã tải ảnh lên thành công');
        } catch (error) {
            console.error('Upload failed', error);
            // Keep the images that were uploaded before the failure
            if (uploadedUrls.length > 0) onChange([...value, ...uploadedUrls]);
            toast.error(error instanceof Error && error.message ? error.message : 'Lỗi khi tải ảnh lên');
        } finally {
            setIsUploading(false);
            resetInput();
        }
    };

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {value.map((url) => (
                    <div key={url} className="relative aspect-square rounded-lg overflow-hidden border border-gray-200 bg-gray-50 group">
                        <img
                            src={mediaService.getFileUrl(url)}
                            alt="Preview"
                            className="w-full h-full object-cover"
                        />
                        <button
                            type="button"
                            onClick={() => onRemove(url)}
                            className="absolute top-1 right-1 p-1 bg-red-500 rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                        >
                            <X className="w-3 h-3 text-white" />
                        </button>
                    </div>
                ))}
                
                <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="aspect-square flex flex-col items-center justify-center border-2 border-dashed border-gray-200 rounded-lg bg-gray-50 hover:bg-gray-100 hover:border-gray-300 transition-all text-gray-400 hover:text-gray-600 gap-2"
                >
                    {isUploading ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                        <>
                            <ImagePlus className="w-6 h-6" />
                            <span className="text-xs">Tải ảnh lên</span>
                        </>
                    )}
                </button>
            </div>
            
            <input
                type="file"
                multiple
                accept={ALLOWED_IMAGE_TYPES.join(',')}
                className="hidden"
                ref={fileInputRef}
                onChange={handleUpload}
            />
        </div>
    );
}
