import { useState } from 'react'
import { Extension, EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import { TextStyle, FontFamily, FontSize } from '@tiptap/extension-text-style'
import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Table2,
  Link2,
  Unlink,
  Plus,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Modal } from '@/components/ui/feedback/modal'
import { Button } from '@/components/ui/actions/button'
import { formControlClassName } from '@/components/ui/forms/form-control'
import { LegalPaper } from './LegalPaper'
import { toMarkup, fromMarkup } from './word'
import type { LegalText } from './api/legal'

import { layoutTag } from './wordLayout'

const WordParagraph = Extension.create({
  name: 'wordParagraph',
  addGlobalAttributes() {
    return [
      {
        types: ['tableRow'],
        attributes: {
          signatures: {
            default: false,
            parseHTML: (el: HTMLElement) => el.classList.contains('legal-signatures'),
            renderHTML: (attrs) => attrs.signatures ? { class: 'legal-signatures' } : {},
          },
        },
      },
      {
        types: ['heading', 'paragraph', 'listItem'],
        attributes: {
          wordFormat: {
            default: null,
            parseHTML: (element: HTMLElement) => {
              const style = document.createElement('span').style
              for (const key of [
                'font-family',
                'font-size',
                'color',
                'line-height',
                'margin-left',
                'margin-right',
                'margin-top',
                'margin-bottom',
                'text-indent',
                'break-before',
                'break-after',
              ]) {
                style.setProperty(key, element.style.getPropertyValue(key))
              }
              return style.cssText || null
            },
            renderHTML: (attrs) =>
              attrs.wordFormat ? { style: attrs.wordFormat } : {},
          },
        },
      },
    ]
  },
})

export function WordEditor({
  value,
  onChange,
  label,
}: {
  value: LegalText
  onChange: (t: LegalText) => void
  label: string
}) {
  const [link, setLink] = useState<string | null>(null)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, autolink: false },
        heading: { levels: [1, 2, 3, 4, 5, 6] },
      }),
      TextStyle,
      FontFamily,
      FontSize,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      WordParagraph,
      TableKit.configure({
        table: {
          resizable: true,
          handleWidth: 6,
          cellMinWidth: 36,
          lastColumnResizable: false,
        },
      }),
    ],
    content: toMarkup(value),
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: 'legal-typeset',
        'aria-label': 'Nội dung văn bản',
        role: 'textbox',
        'aria-multiline': 'true',
      },
    },
    onUpdate: ({ editor }) => {
      const next = fromMarkup(editor.getHTML())
      next.markup = layoutTag(value.markup) + next.markup
      onChange(next)
    },
  })
  if (!editor) return null
  const chain = () => editor.chain().focus()
  const tool = (
    Icon: LucideIcon,
    title: string,
    execute: () => void,
    active = false,
    disabled = false
  ) => (
    <Button
      type="button"
      key={title}
      variant="ghost"
      size="icon"
      aria-label={title}
      title={title}
      disabled={disabled}
      aria-pressed={active}
      className={
        'size-8 rounded-md ' + (active ? 'bg-accent-soft text-accent-text' : '')
      }
      onMouseDown={(e) => e.preventDefault()}
      onClick={execute}
    >
      <Icon size={16} />
    </Button>
  )
  const style = editor.getAttributes('textStyle')
  const heading = editor.getAttributes('heading').level
  const paragraph = document.createElement('span').style
  paragraph.cssText = editor.state.selection.$from.parent.attrs.wordFormat ?? ''
  const fonts = ['Times New Roman', 'Arial', 'Georgia', 'Courier New']
  const sizes = [
    '10',
    '11',
    '12',
    '13',
    '14',
    '16',
    '18',
    '20',
    '24',
    '28',
    '32',
  ]
  return (
    <>
      <div
        className="border-border bg-surface sticky top-0 z-10 mb-4 flex flex-nowrap items-center gap-1 overflow-x-auto overscroll-x-contain rounded-xl border p-2 shadow-sm [&>*]:shrink-0"
        role="toolbar"
        aria-label="Định dạng văn bản"
      >
        <div className="border-border flex items-center gap-0.5 border-l pl-1 first:border-0 first:pl-0">
          {tool(
            Undo2,
            'Hoàn tác',
            () => chain().undo().run(),
            false,
            !editor.can().undo()
          )}
          {tool(
            Redo2,
            'Làm lại',
            () => chain().redo().run(),
            false,
            !editor.can().redo()
          )}
        </div>
        <CustomSelect
          floating
          size="sm"
          label="Kiểu đoạn"
          className="w-[8.25rem] [&>span:first-child]:sr-only"
          triggerClassName="border-transparent bg-surface hover:bg-accent-soft px-2 rounded-md text-sm"
          value={String(heading ?? 0)}
          options={['Văn bản', 'Tên văn bản', 'Điều khoản', 'Tiêu đề phụ'].map(
            (label, i) => ({ label, value: String(i) })
          )}
          onChange={(v) =>
            v === '0'
              ? chain().setParagraph().run()
              : chain()
                  .setHeading({ level: Number(v) as 1 | 2 | 3 })
                  .run()
          }
        />
        <CustomSelect
          floating
          size="sm"
          className="w-44 [&>span:first-child]:sr-only"
          triggerClassName="border-transparent bg-surface hover:bg-accent-soft px-2 rounded-md text-sm"
          label="Phông chữ"
          value={
            style.fontFamily ||
            paragraph.fontFamily.replace(/['"]/g, '') ||
            fonts[0]
          }
          options={fonts.map((value) => ({ value, label: value }))}
          onChange={(v) => chain().setFontFamily(v).run()}
        />
        <CustomSelect
          floating
          size="sm"
          className="w-[4.25rem] [&>span:first-child]:sr-only"
          triggerClassName="border-transparent bg-surface hover:bg-accent-soft px-2 rounded-md text-sm"
          label="Cỡ chữ"
          value={
            (style.fontSize || paragraph.fontSize)?.replace('pt', '') ||
            (heading === 1 ? '20' : heading ? '14' : '13')
          }
          options={sizes.map((value) => ({ value, label: value }))}
          onChange={(v) =>
            chain()
              .setFontSize(v + 'pt')
              .run()
          }
        />
        <div className="border-border flex items-center gap-0.5 border-l pl-1 first:border-0 first:pl-0">
          {tool(
            Bold,
            'In đậm',
            () => chain().toggleBold().run(),
            editor.isActive('bold')
          )}
          {tool(
            Italic,
            'In nghiêng',
            () => chain().toggleItalic().run(),
            editor.isActive('italic')
          )}
          {tool(
            Underline,
            'Gạch chân',
            () => chain().toggleUnderline().run(),
            editor.isActive('underline')
          )}
        </div>
        <div className="border-border flex items-center gap-0.5 border-l pl-1">
          {[AlignLeft, AlignCenter, AlignRight, AlignJustify].map((Icon, i) => {
            const align = ['left', 'center', 'right', 'justify'][i]
            return tool(
              Icon,
              ['Căn trái', 'Căn giữa', 'Căn phải', 'Căn đều'][i],
              () => chain().setTextAlign(align).run(),
              editor.isActive({ textAlign: align })
            )
          })}
        </div>
        <div className="border-border flex items-center gap-0.5 border-l pl-1 first:border-0 first:pl-0">
          {tool(
            List,
            'Danh sách',
            () => chain().toggleBulletList().run(),
            editor.isActive('bulletList')
          )}
          {tool(
            ListOrdered,
            'Đánh số',
            () => chain().toggleOrderedList().run(),
            editor.isActive('orderedList')
          )}
        </div>
        <div className="border-border flex items-center gap-0.5 border-l pl-1 first:border-0 first:pl-0">
          {tool(
            Link2,
            'Chèn liên kết',
            () => setLink(editor.getAttributes('link').href ?? ''),
            editor.isActive('link'),
            editor.state.selection.empty && !editor.isActive('link')
          )}
          {editor.isActive('link') &&
            tool(Unlink, 'Bỏ liên kết', () =>
              chain().extendMarkRange('link').unsetLink().run()
            )}
          {tool(
            Table2,
            'Chèn bảng',
            () => chain().insertTable({ rows: 3, cols: 2 }).run(),
            false,
            editor.isActive('table')
          )}
        </div>
        {editor.isActive('table') && (
          <>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => chain().addRowAfter().run()}
            >
              <Plus size={14} />
              Hàng
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => chain().addColumnAfter().run()}
            >
              <Plus size={14} />
              Cột
            </Button>
            {tool(Trash2, 'Xóa bảng', () => chain().deleteTable().run())}
          </>
        )}
      </div>
      <LegalPaper label={label} source={value.markup ?? undefined}>
        <EditorContent editor={editor} />
      </LegalPaper>
      {link !== null && (
        <Modal
          title="Liên kết"
          onClose={() => setLink(null)}
          footer={
            <Button
              disabled={!/^https?:\/\/\S+$/i.test(link)}
              onClick={() => {
                chain().extendMarkRange('link').setLink({ href: link }).run()
                setLink(null)
              }}
            >
              Áp dụng
            </Button>
          }
        >
          <input
            className={formControlClassName}
            aria-label="Địa chỉ liên kết"
            placeholder="https://"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />
        </Modal>
      )}
    </>
  )
}
